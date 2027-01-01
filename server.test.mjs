import test from 'node:test';
import assert from 'node:assert/strict';
import { createDarkFinmoServer } from './server.mjs';
import { createResearchPageService } from './research-page.mjs';
import { buildContentSecurityPolicy, buildBrowserInferenceWorkerContentSecurityPolicy } from './content-security-policy.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
const HERE = dirname(fileURLToPath(import.meta.url));
let server;
let baseUrl;

function postResearchJson(base, path, payload, signal) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    ...(signal ? { signal } : {}),
  });
}
function postPublicSearch(base, query, timeRange, signal) {
  return postResearchJson(base, '/api/v1/research/search', {
    query,
    ...(timeRange ? { timeRange } : {}),
  }, signal);
}
test.before(async () => {
  server = createDarkFinmoServer({
    sourceBackupToken: 'test-source-backup-token-abcdefghijklmnopqrstuvwxyz-1234567890',
    htmlPath: join(HERE, 'test-fixtures', 'index.html'),
    instrumentLookup: ({ query }) => {
      const value = String(query || '').trim().toLowerCase();
      const catalog = [
        { instrumentId: 'apple-inc', symbol: 'AAPL', name: 'Apple Inc.', market: 'United States', exchange: 'NASDAQ', exchangeId: 'nasdaq-equity', currency: 'USD', assetClass: 'equity', metadataStatus: 'unverified_reference', source: { name: 'Test curated catalogue', url: 'https://example.com/catalogue', checkedOn: '2026-11-25' } },
        { instrumentId: 'tata-consultancy', symbol: 'TCS', name: 'Tata Consultancy Services', market: 'India', exchange: 'NSE', exchangeId: 'nse-equity', currency: 'INR', assetClass: 'equity', metadataStatus: 'unverified_reference', source: { name: 'Test curated catalogue', url: 'https://example.com/catalogue', checkedOn: '2026-11-25' } },
        { instrumentId: 'abc-india', symbol: 'ABC', name: 'ABC Limited', market: 'India', exchange: 'NSE', exchangeId: 'nse-equity', currency: 'INR', assetClass: 'equity', metadataStatus: 'unverified_reference', source: { name: 'Test curated catalogue', url: 'https://example.com/catalogue', checkedOn: '2026-11-25' } },
        { instrumentId: 'abc-us', symbol: 'ABC', name: 'ABC Inc.', market: 'United States', exchange: 'NASDAQ', exchangeId: 'nasdaq-equity', currency: 'USD', assetClass: 'equity', metadataStatus: 'unverified_reference', source: { name: 'Test curated catalogue', url: 'https://example.com/catalogue', checkedOn: '2026-11-25' } },
      ];
      return catalog.filter((item) => [item.symbol, item.name, item.market, item.exchange, item.exchangeId, item.assetClass].some((field) => field.toLowerCase().includes(value)));
    },
    marketData: {
      getCryptoQuote: async (symbol) => {
        if (symbol === 'ETH-USD') {
          const error = new Error('Written provider permission is not configured.');
          error.statusCode = 503; error.code = 'market_data_rights_unverified'; throw error;
        }
        if (symbol !== 'BTC-USD') {
          const error = new Error('Supported public crypto pairs are BTC-USD and ETH-USD.');
          error.statusCode = 400; error.code = 'unsupported_symbol'; throw error;
        }
        return { symbol, currency: 'USD', status: 'corroborated', indicativePrice: 100.1, retrievedAt: '2026-10-16T12:00:00.000Z', checkedAt: '2026-10-16T12:00:00.000Z', dataMode: 'exchange_last_trade_snapshot', sources: [], decision: 'abstain', forecastGenerated: false };
      },
      getMarketDataSources: () => ({ displayEnabled: true, displayRightsVerified: true, accessStatus: 'enabled_after_explicit_provider_permission', coverage: { supportedSymbols: ['BTC-USD', 'ETH-USD'], equities: 'not_configured' }, sources: [], limitations: [] })
    },
    equityData: {
      getStatus: () => ({ provider: 'Alpha Vantage', configured: true, displayEnabled: true, realtimeConfigured: false }),
      getSources: () => ({
        status: 'configured_but_not_yet_live_verified',
        provider: { id: 'alpha-vantage-daily', name: 'Alpha Vantage', apiKeyRequired: true },
        limitations: ['Daily only.']
      }),
      getDailySeries: async (rawSymbol) => {
        const symbol = typeof rawSymbol === 'string' ? rawSymbol.trim().toUpperCase() : '';
        if (symbol !== 'IBM') {
          const error = new Error('The provider did not recognise this symbol.');
          error.statusCode = 400; error.code = 'invalid_symbol'; throw error;
        }
        return {
          provider: 'Alpha Vantage', symbol, status: 'available', dataMode: 'end_of_day_daily_bars',
          retrievedAt: '2026-10-16T11:59:59.000Z', checkedAt: '2026-10-16T12:00:00.000Z', latestBarDate: '2026-10-15',
          observations: [{date:'2026-10-15',open:101,high:105,low:100,close:104,volume:12345}],
          observationCount: 1, decision: 'abstain', forecastGenerated: false
        };
      }
    },
    marketHistory: {
      getSources: () => ({
        provider: 'GetMarketHistory', status: 'enabled_historical_daily_summary', enabled: true,
        apiKeyRequired: false, dataset: 'stocks/us', maximumBars: 100,
        providerAddressLimitSeconds: 30, singleInstanceRateLimiter: true,
        rawBarsReturnedToClient: false, rawRedistributionAllowed: false, derivedWorksPermitted: true,
        rightsStatus: 'terms_permitted_derived_outputs', forecastGenerated: false
      }),
      getSummary: async (symbol) => {
        if (String(symbol).toUpperCase() === 'RATE') {
          const error = new Error('The provider address request interval has not elapsed.');
          error.statusCode = 429; error.code = 'local_request_interval'; throw error;
        }
        if (String(symbol).toUpperCase() === 'FUTURE') {
          const error = new Error('The provider returned a future-dated daily bar.');
          error.statusCode = 502; error.code = 'future_upstream_timestamp'; throw error;
        }
        if (String(symbol).toUpperCase() !== 'AAPL') {
          const error = new Error('The free US historical dataset does not include this ticker.');
          error.statusCode = 404; error.code = 'unsupported_symbol'; throw error;
        }
        return {
          provider: 'GetMarketHistory', symbol: 'AAPL', dataset: 'stocks/us', status: 'available',
          dataMode: 'historical_daily_derived_summary', interval: '1d',
          sourceVenue: 'US consolidated tape',
          retrievedAt: '2026-11-26T12:00:00.000Z', checkedAt: '2026-11-26T12:00:00.000Z',
          sample: { barsAnalyzed: 100, windowStart: '2026-07-01T13:30:00.000Z', windowEnd: '2026-11-23T14:30:00.000Z', latestBarAgeHours: 69.5, freshnessStatus: 'delayed' },
          metrics: { windowReturnPct: 2.5, dailyReturnStdDevPct: 0.23, maxDrawdownPct: -1.2, windowRangePct: 4.1, positiveDays: 55, negativeDays: 43, unchangedDays: 1 },
          provenance: { source: { rightsStatus: 'terms_permitted_derived_outputs' } },
          cache: { hit: false, ageSeconds: 0, ttlSeconds: 21600 },
          rawSeriesIncluded: false, rawBarsReturnedToClient: false, forecastGenerated: false,
          decision: 'abstain', disclaimer: 'Delayed derived historical statistics only.'
        };
      }
    },
    researchPage: {
      status: () => ({ mode: 'test_public_html_extraction', apiKeyRequired: false, paidProviderRequired: false }),
      retrieve: async (url) => {
        if (url === 'http://127.0.0.1/private') {
          const error = new Error('Only public HTTPS websites can be imported.');
          error.code = 'unsafe_page_url'; error.statusCode = 400; throw error;
        }
        return {
          sourceUrl: url, finalUrl: url, canonicalUrl: url, title: 'Recovered test page',
          description: 'A sample public HTML page.', publishedAt: null,
          publisherDeclaredAuthors: ['Recovered Page Author'],
          publisherDeclaredName: 'Recovered Page Publisher',
          publisherAttributionStatus: 'self_declared_unverified',
          headings: ['Recovered test page'],
          text: 'A recovered public article contains enough text for a local analysis flow and source review. This text remains unverified page content.',
          wordCount: 23, paragraphCount: 1, paragraphs: ['A recovered public article contains enough text for a local analysis flow and source review.'],
          retrievedAt: '2026-11-29T09:00:00.000Z', contentType: 'text/html',
          status: 'extracted_unverified_public_page', apiKeyRequired: false
        };
      }
    },
    webSearch: {
      search: async (query, options = {}) => {
        if (options.timeRange && !['day', 'month', 'year'].includes(options.timeRange)) {
          const e = new Error('Time range must be any date, past day, past month, or past year.');
          e.statusCode = 400; e.code = 'invalid_time_range'; throw e;
        }
        const clean = String(query || '').trim();
        if (clean.length < 2) { const e = new Error('Enter at least 2 characters to search.'); e.statusCode = 400; e.code = 'invalid_query'; throw e; }
        if (clean === 'offline') { const e = new Error('Use direct links.'); e.statusCode = 503; e.code = 'search_unavailable'; throw e; }
        if (clean === 'busy') { const e = new Error('Retry when a public search slot is available.'); e.statusCode = 503; e.code = 'search_busy'; throw e; }
        return {
          query: clean, status: 'ok', provider: 'SearXNG public metasearch', searchNode: 'test-node',
          generatedAt: '2026-10-16T12:00:00.000Z', resultCount: 1, apiKeyRequired: false,
          retrievedAt: '2026-10-16T12:00:00.000Z', timeRange: options.timeRange || null,
          timeRangeFiltering: options.timeRange ? 'Requested from the metasearch node.' : 'No time-range filter requested.',
          results: [{ title: 'Finance research result', url: 'https://example.com/research', snippet: 'Example source', engine: 'test engine', publishedDate: null, publicationDateStatus: 'not_provided', retrievedAt: '2026-10-16T12:00:00.000Z' }],
          cache: { hit: false, ageSeconds: 0 }
        };
      },
      status: () => ({ mode: 'free_public_web_metasearch', apiKeyRequired: false, metasearchNodesConfigured: 5, directFallbacks: [{name:'Google',url:'https://www.google.com/search?q='},{name:'DuckDuckGo',url:'https://html.duckduckgo.com/html/?q='}] })
    },
    worldBankData: {
      status: () => ({ provider: 'World Bank Indicators API v2', available: true, authenticationRequired: false, annualSeries: true, maximumConcurrentSeries: 8 }),
      research: async (query) => {
        const clean = String(query || '').trim();
        if (clean.length < 2) {
          const error = new Error('Macro research queries must contain 2 to 220 characters.');
          error.code = 'invalid_query'; error.statusCode = 400; throw error;
        }
        return {
          provider: 'World Bank Indicators API v2',
          retrievedAt: '2026-12-04T08:00:00.000Z',
          query: clean,
          series: [{
            country: { code: 'IND', name: 'India' },
            indicator: { code: 'NY.GDP.MKTP.KD.ZG', name: 'GDP growth (annual %)', unit: '% annual change' },
            sourceUrl: 'https://api.worldbank.org/v2/country/IND/indicator/NY.GDP.MKTP.KD.ZG?format=json',
            observations: [{ year: '2024', value: 6.5, unit: '% annual change' }]
          }],
          warnings: [],
          note: 'Annual observations only.'
        };
      }
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});
test.after(async () => {
  if (server && server.listening) await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
});
test('health explicitly marks live capabilities not configured', async () => {
  const r = await fetch(baseUrl + '/api/health'); const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.status, 'ok'); assert.equal(b.mode, 'local_first_research');
  assert.equal(b.capabilities.localDataAnalysis, 'available');
  assert.equal(b.capabilities.localModelEvaluation, 'available');
  assert.equal(b.capabilities.localScientistTools, 'available');
  assert.equal(b.capabilities.historicalUsDailySummary, 'available');
  assert.equal(b.capabilities.validatedFinancialForecasts, 'not_configured');
  assert.equal(b.capabilities.liveBrokerExecution, 'disabled');
  assert.equal(b.marketData, 'partial_public_crypto'); assert.equal(b.equitiesMarketData, 'historical_daily_configured'); assert.equal(b.realtimeEquities, false); assert.deepEqual(b.supportedCryptoPairs, ['BTC-USD', 'ETH-USD']); assert.equal(b.forecastEngine, 'not_configured');
  assert.equal(b.persistence, process.env.VITE_NEON_DATA_API_URL?.trim() ? 'neon_data_api_configured_not_e2e_verified' : 'not_configured'); assert.equal(b.authentication, process.env.VITE_NEON_AUTH_URL?.trim() ? 'neon_auth_configured_not_e2e_verified' : 'not_configured'); assert.equal(b.liveTrading, false);
  assert.equal(b.release.runtimeBranch, process.env.RENDER_GIT_BRANCH || null);
  assert.equal(b.release.runtimeCommit, process.env.RENDER_GIT_COMMIT || null);
  assert.equal(typeof b.release.branch === 'string' || b.release.branch === null, true);
  assert.equal(typeof b.release.commit === 'string' || b.release.commit === null, true);
  assert.equal(b.release.buildCommit === null || /^[a-f0-9]{40}$/.test(b.release.buildCommit), true);
  assert.equal(b.release.commit, b.release.buildCommit || b.release.runtimeCommit);
  assert.equal(b.release.runtimeMatchesBuild, b.release.buildCommit && b.release.runtimeCommit
    ? b.release.buildCommit === b.release.runtimeCommit : null);
  assert.equal(b.release.builtAt === null || Number.isFinite(Date.parse(b.release.builtAt)), true);
  assert.ok(Number.isFinite(Date.parse(b.checkedAt)), 'health check timestamp is valid ISO date-time');
});
test('health reports Neon client configuration without exposing endpoint values or claiming end-to-end verification', async () => {
  const oldAuth = process.env.VITE_NEON_AUTH_URL;
  const oldDataApi = process.env.VITE_NEON_DATA_API_URL;
  process.env.VITE_NEON_AUTH_URL = 'https://auth.health-check.invalid';
  process.env.VITE_NEON_DATA_API_URL = 'https://data.health-check.invalid';
  try {
    const r = await fetch(baseUrl + '/api/health');
    const b = await r.json();
    assert.equal(r.status, 200);
    assert.equal(b.authentication, 'neon_auth_configured_not_e2e_verified');
    assert.equal(b.persistence, 'neon_data_api_configured_not_e2e_verified');
    assert.equal(JSON.stringify(b).includes('health-check.invalid'), false);
  } finally {
    if (oldAuth === undefined) delete process.env.VITE_NEON_AUTH_URL;
    else process.env.VITE_NEON_AUTH_URL = oldAuth;
    if (oldDataApi === undefined) delete process.env.VITE_NEON_DATA_API_URL;
    else process.env.VITE_NEON_DATA_API_URL = oldDataApi;
  }
});
test('mobile navigation helper is injected on the main page', async () => {
  const r = await fetch(baseUrl + '/'); const html = await r.text();
  assert.equal(r.status, 200);
  assert.ok(html.includes('<script type="module" src="/mobile-nav.mjs"></script>'));
  assert.match(r.headers.get('content-security-policy') || '', /script-src 'self'/);
});
test('main-page inline script uses a fresh CSP nonce instead of unsafe-inline', async () => {
  async function readNonce() {
    const response = await fetch(baseUrl + '/');
    const html = await response.text();
    const policy = response.headers.get('content-security-policy') || '';
    const inlineTags = [...html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>/gi)].map((match) => match[0]);
    assert.equal(response.status, 200);
    assert.equal(inlineTags.length, 1, 'the current page should have one parser-inserted inline script');
    const nonce = inlineTags[0].match(/\bnonce="([^"]+)"/i)?.[1];
    assert.ok(nonce, 'the inline script must have a nonce');
    assert.ok(policy.includes("'nonce-" + nonce + "'"), 'the response CSP must authorize that inline script nonce');
    assert.doesNotMatch(policy, /script-src[^;]*unsafe-inline/, 'script-src must not allow arbitrary inline scripts');
    assert.match(policy, /wasm-unsafe-eval/, 'WebAssembly inference support must remain enabled');
    return nonce;
  }

  const firstNonce = await readNonce();
  const secondNonce = await readNonce();
  assert.notEqual(firstNonce, secondNonce, 'each HTML response must receive an independent nonce');
});
test('local CSV import modules are served from the same origin', async () => {
  for (const asset of ['/csv-import.mjs', '/csv-series.mjs', '/csv-chart.mjs', '/market-record.mjs', '/mobile-nav.mjs']) {
    const r = await fetch(baseUrl + asset); const b = await r.text();
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /javascript/);
    assert.match(r.headers.get('x-content-type-options'), /nosniff/); assert.ok(b.length > 100);
  }
});
test('instrument catalogue returns stable identity and explicit unverified metadata without prices', async () => {
  const r = await fetch(baseUrl + '/api/v1/instruments?q=nifty'); const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.count, 1); assert.equal(b.items[0].symbol, 'NIFTY 50');
  assert.equal(b.items[0].instrumentId, 'nse-equity:index:nifty-50');
  assert.equal(b.items[0].exchangeId, 'nse-equity');
  assert.equal(b.items[0].metadataStatus, 'unverified_reference');
  assert.equal(b.items[0].source.verified, false);
  assert.equal(b.catalogStatus, 'reference_only_unverified');
  assert.equal(b.metadataVerificationRequired, true);
  assert.equal(b.pricesIncluded, false); assert.equal(b.marketDataConnected, false); assert.equal('price' in b.items[0], false);
});
test('instrument catalogue filters by market, exchange and asset class', async () => {
  const india = await fetch(baseUrl + '/api/v1/instruments?market=India'); const indiaBody = await india.json();
  assert.equal(india.status, 200); assert.equal(indiaBody.count, 4); assert.ok(indiaBody.items.every((item) => item.market === 'India'));
  const nasdaq = await fetch(baseUrl + '/api/v1/instruments?exchange=NASDAQ'); const nasdaqBody = await nasdaq.json();
  assert.equal(nasdaqBody.count, 2); assert.ok(nasdaqBody.items.every((item) => item.exchangeId === 'nasdaq-equity'));
  const crypto = await fetch(baseUrl + '/api/v1/instruments?assetClass=crypto'); const cryptoBody = await crypto.json();
  assert.equal(cryptoBody.count, 2);
});
test('exchange master returns sourced regular-session schedules and calendar coverage limits', async () => {
  const r = await fetch(baseUrl + '/api/v1/exchanges'); const b = await r.json();
  assert.equal(r.status, 200); assert.ok(b.count >= 5);
  const nse = b.items.find((item) => item.code === 'NSE');
  assert.equal(nse.timeZone, 'Asia/Kolkata');
  assert.deepEqual([nse.regularSession.open, nse.regularSession.close], ['09:15', '15:30']);
  assert.equal(b.holidayCalendarsConfigured, true);
  assert.equal(b.calendarCoverageStatus, 'partial_by_venue_and_year');
  assert.ok(b.calendarCoverage.some((item) => item.exchangeId === 'nse-equity' && item.year === 2026));
  assert.equal(b.specialSessionsFullyConfigured, false);
  assert.ok(b.limitations.some((item) => /BSE holiday calendars/i.test(item)));
});
test('exchange API exposes NYSE Arca extended hours as dated reference metadata only', async () => {
  const r = await fetch(baseUrl + '/api/v1/exchanges');
  const b = await r.json();
  assert.equal(r.status, 200);
  const arca = b.items.find((item) => item.code === 'NYSE_ARCA');
  assert.ok(arca);
  assert.deepEqual([arca.regularSession.open, arca.regularSession.close], ['09:30', '16:00']);
  assert.equal(arca.extendedSessionSchedule.effectiveFrom, '2026-12-06');
  assert.equal(arca.extendedSessionSchedule.status, 'published_schedule_reference_only');
  assert.equal(arca.extendedSessionSchedule.source.id, 'nyse-arca-rm-26-08');
  assert.equal(arca.extendedSessionSchedule.sessions.length, 4);
});

test('exchange session endpoint returns only a regular-hours window match, not an open-market claim', async () => {
  const r = await fetch(baseUrl + '/api/v1/exchanges/session?exchange=NSE&timestamp=2026-11-25T03:45:00Z');
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.status, 'within_regular_session_window');
  assert.equal(b.withinRegularSessionWindow, true);
  assert.equal(b.tradingDayConfirmed, false);
  assert.equal(b.holidayCalendarStatus, 'published_official_schedule');
  assert.equal(b.scheduledTradingDay, true);
  assert.equal(b.liveMarketConnected, false);
  assert.equal(b.decision, 'scheduled_session_window_match_not_market_open_confirmation');
});
test('exchange calendar endpoint returns a sourced NSE holiday without a session-window false positive', async () => {
  const r = await fetch(baseUrl + '/api/v1/exchanges/calendar?exchange=NSE&date=2026-12-25');
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.holidayCalendarStatus, 'published_official_schedule');
  assert.equal(b.scheduledTradingDay, false);
  assert.equal(b.holiday.name, 'Christmas');
  assert.match(b.source.url, /CMTR71775\.pdf$/);
});
test('exchange calendar endpoint exposes Nasdaq early-close date and does not claim an open market', async () => {
  const r = await fetch(baseUrl + '/api/v1/exchanges/session?exchange=NASDAQ&timestamp=2026-11-27T18:00:00Z');
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.earlyClose.name, 'Day after Thanksgiving');
  assert.equal(b.session.close, '13:00');
  assert.equal(b.withinRegularSessionWindow, false);
  assert.equal(b.reason, 'at_or_after_early_close');
  assert.equal(b.tradingDayConfirmed, false);
});
test('exchange calendar endpoint rejects dates without required query fields', async () => {
  const r = await fetch(baseUrl + '/api/v1/exchanges/calendar?exchange=NSE');
  const b = await r.json();
  assert.equal(r.status, 400);
  assert.equal(b.error, 'invalid_request');
});
test('exchange segment catalogue lists NSE Commodity Derivatives as a separate calendar', async () => {
  const r = await fetch(baseUrl + '/api/v1/exchange-segments');
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.count, 1);
  assert.equal(b.items[0].segmentId, 'nse-commodity-derivatives');
  assert.equal(b.items[0].annualSource.id, 'nse-com-71784-2026');
  assert.equal(b.items[0].year, 2026);
  assert.equal(b.liveMarketConnected, false);
  assert.equal(b.pricesIncluded, false);
});
test('NSE Commodity calendar API returns session-specific statuses and category-specific evening hours', async () => {
  const r = await fetch(baseUrl + '/api/v1/exchange-segments/calendar?segment=nse-commodity-derivatives&date=2026-03-03&commodityCategory=internationally_referenceable_non_agri');
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.calendarStatus, 'published_official_schedule');
  assert.equal(b.holiday.name, 'Holi');
  assert.equal(b.sessions.morning.status, 'closed');
  assert.equal(b.sessions.evening.status, 'open');
  assert.equal(b.sessions.evening.opensAt, '17:00');
  assert.equal(b.sessions.evening.closesAt, '23:55');
  assert.equal(b.tradingDayConfirmed, false);
  assert.equal(b.liveMarketConnected, false);
});
test('NSE Commodity calendar API applies the 15 January election-session amendment', async () => {
  const r = await fetch(baseUrl + '/api/v1/exchange-segments/calendar?segment=nse-commodity-derivatives&date=2026-01-15');
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.sessions.morning.status, 'closed');
  assert.equal(b.sessions.morning.source.id, 'nse-com-72263-2026');
  assert.equal(b.sessions.evening.status, 'open');
  assert.equal(b.sessions.evening.closesAt, '23:55');
});
test('NSE Commodity calendar API leaves 2027 uncovered and rejects missing query fields', async () => {
  const year = await fetch(baseUrl + '/api/v1/exchange-segments/calendar?segment=nse-commodity-derivatives&date=2027-01-01');
  assert.equal(year.status, 200);
  assert.equal((await year.json()).calendarStatus, 'year_not_covered');
  const missing = await fetch(baseUrl + '/api/v1/exchange-segments/calendar?date=2026-01-01');
  assert.equal(missing.status, 400);
});

test('exchange session endpoint rejects missing exchange and timestamp inputs', async () => {
  const r = await fetch(baseUrl + '/api/v1/exchanges/session?exchange=NSE');
  const b = await r.json();
  assert.equal(r.status, 400);
  assert.equal(b.error, 'invalid_request');
});
test('analysis abstains instead of inventing a forecast', async () => {
  const r = await fetch(baseUrl + '/api/v1/analysis', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbol: 'NIFTY 50', horizon: '5 trading days' }) });
  const b = await r.json(); assert.equal(r.status, 503); assert.equal(b.error, 'capability_not_configured'); assert.equal(b.generated, false); assert.equal(b.liveDataConnected, false);
});
test('source recovery endpoint requires a bearer token', async () => {
  const missing = await fetch(baseUrl + '/api/v1/recovery/source.tar.gz');
  assert.equal(missing.status, 401);
  assert.equal((await missing.json()).error, 'source_backup_unauthorized');
  const wrong = await fetch(baseUrl + '/api/v1/recovery/source.tar.gz', { headers: { authorization: 'Bearer wrong-token' } });
  assert.equal(wrong.status, 401);
});
test('source recovery endpoint streams a gzip archive only after authorization', async () => {
  const r = await fetch(baseUrl + '/api/v1/recovery/source.tar.gz', {
    headers: { authorization: 'Bearer test-source-backup-token-abcdefghijklmnopqrstuvwxyz-1234567890' }
  });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /application\/gzip/);
  assert.match(r.headers.get('content-disposition'), /darkfinmo-source-backup\.tar\.gz/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const body = Buffer.from(await r.arrayBuffer());
  assert.ok(body.length > 1000);
  assert.equal(body[0], 0x1f); assert.equal(body[1], 0x8b);

  // Validate the actual archive entries, not only the gzip magic bytes.
  const tar = gunzipSync(body);
  const paths = [];
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, end) => header.subarray(start, end).toString('utf8').split('\0')[0];
    const name = field(0, 100);
    const prefix = field(345, 500);
    const sizeText = field(124, 136).trim();
    const size = sizeText ? Number.parseInt(sizeText, 8) : 0;
    assert.ok(name.length > 0, 'each tar entry has a name');
    assert.ok(Number.isSafeInteger(size) && size >= 0, 'each tar entry has a valid size');
    paths.push((prefix ? prefix + '/' : '') + name);
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  const normalized = paths.map((path) => path.replace(/^\.\//, '').replace(/\/+$/, ''));
  for (const required of ['server.mjs', 'server.test.mjs', 'index.html', 'README.md']) {
    assert.ok(normalized.includes(required), 'source archive includes ' + required);
  }
  assert.ok(!normalized.some((path) => path.split('/').some((part) =>
    part === '.git' || part === 'node_modules' || part === '.env' || part.startsWith('.env.')
  )), 'source archive excludes Git internals, dependencies and environment files');
});
test('financial intelligence endpoint resolves AAPL, attaches the available derived summary and explicitly abstains', async () => {
  const response = await postResearchJson(baseUrl, '/api/v1/intelligence/search', { query: 'AAPL' });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.query, 'AAPL');
  assert.equal(result.queryType, 'instrument');
  assert.equal(result.resolution.status, 'matched_reference_catalog');
  assert.equal(result.resolution.instrument.symbol, 'AAPL');
  assert.equal(result.marketData.status, 'available');
  assert.equal(result.marketData.summary.metrics.windowReturnPct, 2.5);
  assert.equal(result.marketData.rawCandlesReturned, false);
  assert.equal(result.fiveYearHistory.status, 'not_connected');
  assert.equal(result.scenarios.status, 'not_generated');
  assert.equal(result.investmentPlan.status, 'not_generated');
  assert.equal(result.forecast.generated, false);
  assert.equal(result.research.status, 'evidence_found');
  assert.equal(result.research.results[0].url, 'https://example.com/research');
});

test('financial intelligence endpoint handles general money questions without requiring a ticker', async () => {
  const response = await postResearchJson(baseUrl, '/api/v1/intelligence/search', { query: 'RBI repo rate' });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.queryType, 'financial_or_market_topic');
  assert.equal(result.resolution.status, 'not_found_in_reference_catalog');
  assert.equal(result.marketData.status, 'not_requested');
  assert.equal(result.research.status, 'evidence_found');
  assert.equal(result.forecast.status, 'abstain');
  assert.equal(result.scenarios.status, 'not_generated');
});

test('financial intelligence endpoint requires an exchange disambiguation when ticker matches multiple markets', async () => {
  const response = await postResearchJson(baseUrl, '/api/v1/intelligence/search', { query: 'ABC' });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.resolution.status, 'ambiguous');
  assert.equal(result.resolution.candidates.length, 2);
  assert.equal(result.marketData.status, 'not_requested');
});

test('financial intelligence endpoint keeps NSE data import-only and does not use the US history adapter', async () => {
  const response = await postResearchJson(baseUrl, '/api/v1/intelligence/search', { query: 'TCS' });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.resolution.instrument.exchangeId, 'nse-equity');
  assert.equal(result.marketData.status, 'user_import_required');
  assert.equal(result.marketData.summary, null);
  assert.equal(result.forecast.generated, false);
});

test('financial intelligence endpoint lets a user select the intended exchange for a duplicate symbol', async () => {
  const response = await postResearchJson(baseUrl, '/api/v1/intelligence/search', { query: 'ABC', exchange: 'nse-equity' });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.query, 'ABC');
  assert.equal(result.requestedExchange, 'nse-equity');
  assert.equal(result.resolution.status, 'matched_reference_catalog');
  assert.equal(result.resolution.instrument.exchangeId, 'nse-equity');
  assert.equal(result.marketData.status, 'user_import_required');
});

test('financial intelligence endpoint rejects malformed exchange selectors', async () => {
  const response = await postResearchJson(baseUrl, '/api/v1/intelligence/search', { query: 'AAPL', exchange: 'https://example.com' });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'invalid_exchange');
});

test('financial intelligence endpoint rejects invalid queries and exposes capability status', async () => {
  const invalid = await postResearchJson(baseUrl, '/api/v1/intelligence/search', { query: 'x' });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error, 'invalid_query');
  const status = await fetch(baseUrl + '/api/v1/intelligence/search/status');
  const capabilities = await status.json();
  assert.equal(status.status, 200);
  assert.equal(capabilities.feature, 'stock_intelligence_search_v1');
  assert.equal(capabilities.apiKeyRequired, false);
  assert.equal(capabilities.validatedForecasts, 'not_generated');
});

test('public page recovery route returns extracted source text with provenance and no provider key', async () => {
  const response = await fetch(baseUrl + '/api/v1/research/page', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.com/research' })
  });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.sourceUrl, 'https://example.com/research');
  assert.equal(result.title, 'Recovered test page');
  assert.deepEqual(result.publisherDeclaredAuthors, ['Recovered Page Author']);
  assert.equal(result.publisherDeclaredName, 'Recovered Page Publisher');
  assert.equal(result.publisherAttributionStatus, 'self_declared_unverified');
  assert.equal(result.status, 'extracted_unverified_public_page');
  assert.equal(result.apiKeyRequired, false);
  assert.equal(result.retrievedAt, '2026-11-29T09:00:00.000Z');
  assert.ok(result.text.includes('remains unverified'));
});
test('public page recovery route rejects an unsafe URL without fetching it', async () => {
  const response = await fetch(baseUrl + '/api/v1/research/page', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1/private' })
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'unsafe_page_url');
});

test('public page recovery status reports no provider key requirement', async () => {
  const response = await fetch(baseUrl + '/api/v1/research/page/status');
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.apiKeyRequired, false);
  assert.equal(result.paidProviderRequired, false);
});

test('free web search route aborts upstream work when the browser disconnects', async () => {
  let markSearchStarted;
  const searchStarted = new Promise((resolve) => { markSearchStarted = resolve; });
  let receivedSignal;
  let markUpstreamAborted;
  const upstreamAbort = new Promise((resolve) => { markUpstreamAborted = resolve; });
  const telemetryEvents = [];
  const webSearch = {
    status: () => ({ status: 'test' }),
    search: (_query, options) => new Promise((_resolve, reject) => {
      receivedSignal = options.signal;
      receivedSignal.addEventListener('abort', () => {
        markUpstreamAborted();
        reject(receivedSignal.reason);
      }, { once: true });
      markSearchStarted();
    }),
  };
  const isolatedServer = createDarkFinmoServer({
    htmlPath: join(HERE, 'test-fixtures', 'index.html'),
    webSearch,
    publicSearchTelemetry: (event) => telemetryEvents.push(event),
  });
  await new Promise((resolve, reject) => {
    isolatedServer.once('error', reject);
    isolatedServer.listen(0, '127.0.0.1', resolve);
  });
  const address = isolatedServer.address();
  const controller = new AbortController();
  try {
    const request = postPublicSearch('http://127.0.0.1:' + address.port, 'cancel me', undefined, controller.signal).catch((error) => error);
    await searchStarted;
    assert.ok(receivedSignal instanceof AbortSignal, 'the route must supply an AbortSignal to the search service');
    controller.abort();
    await request;
    await Promise.race([
      upstreamAbort,
      new Promise((_, reject) => setTimeout(() => reject(new Error('server did not abort the upstream operation after client disconnect')), 1_000)),
    ]);
    assert.equal(receivedSignal.aborted, true, 'disconnecting the browser must abort the server search signal');
    assert.equal(telemetryEvents.length, 1);
    assert.equal(telemetryEvents[0].outcome, 'client_disconnected');
    assert.equal(telemetryEvents[0].responseStatus, null);
    assert.equal(telemetryEvents[0].route, '/api/v1/research/search');
  } finally {
    await new Promise((resolve) => isolatedServer.close(resolve));
  }
});

test('public page route aborts upstream recovery when the browser disconnects', async () => {
  let markRecoveryStarted;
  const recoveryStarted = new Promise((resolve) => { markRecoveryStarted = resolve; });
  let receivedSignal;
  let markUpstreamAborted;
  const upstreamAbort = new Promise((resolve) => { markUpstreamAborted = resolve; });
  const researchPage = {
    status: () => ({ mode: 'test' }),
    retrieve: (_url, options) => new Promise((_resolve, reject) => {
      receivedSignal = options.signal;
      receivedSignal.addEventListener('abort', () => {
        markUpstreamAborted();
        reject(receivedSignal.reason);
      }, { once: true });
      markRecoveryStarted();
    }),
  };
  const isolatedServer = createDarkFinmoServer({
    htmlPath: join(HERE, 'test-fixtures', 'index.html'),
    researchPage,
  });
  await new Promise((resolve, reject) => {
    isolatedServer.once('error', reject);
    isolatedServer.listen(0, '127.0.0.1', resolve);
  });
  const address = isolatedServer.address();
  const controller = new AbortController();
  try {
    const request = fetch('http://127.0.0.1:' + address.port + '/api/v1/research/page', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://publisher.example/article' }),
      signal: controller.signal,
    }).catch((error) => error);
    await recoveryStarted;
    assert.ok(receivedSignal instanceof AbortSignal, 'the route must forward an AbortSignal to page recovery');
    controller.abort();
    await request;
    await Promise.race([
      upstreamAbort,
      new Promise((_, reject) => setTimeout(() => reject(new Error('server did not abort page recovery after client disconnect')), 1_000)),
    ]);
    assert.equal(receivedSignal.aborted, true, 'disconnecting the browser must abort page retrieval');
  } finally {
    await new Promise((resolve) => isolatedServer.close(resolve));
  }
});

test('HTTP disconnect cancels the real page-recovery DNS resolver before HTTPS', async () => {
  let markDnsStarted;
  let markDnsCancelled;
  let rejectLookup;
  let cancelCalls = 0;
  let httpsCalls = 0;
  const dnsStarted = new Promise((resolve) => { markDnsStarted = resolve; });
  const dnsCancelled = new Promise((resolve) => { markDnsCancelled = resolve; });
  const resolver = {
    resolve4: () => new Promise((_resolve, reject) => {
      rejectLookup = reject;
      markDnsStarted();
    }),
    cancel: () => {
      cancelCalls += 1;
      markDnsCancelled();
      const error = new Error('The dedicated DNS resolver was cancelled by the HTTP client disconnect.');
      error.code = 'ECANCELLED';
      rejectLookup?.(error);
    },
  };
  const researchPage = createResearchPageService({
    createDnsResolver: () => resolver,
    timeoutMs: 1_000,
    requestImpl: async () => {
      httpsCalls += 1;
      throw new Error('HTTPS must not begin after the client disconnects during DNS resolution.');
    },
  });
  const isolatedServer = createDarkFinmoServer({
    htmlPath: join(HERE, 'test-fixtures', 'index.html'),
    researchPage,
  });
  await new Promise((resolve, reject) => {
    isolatedServer.once('error', reject);
    isolatedServer.listen(0, '127.0.0.1', resolve);
  });
  const address = isolatedServer.address();
  const controller = new AbortController();
  try {
    const request = fetch('http://127.0.0.1:' + address.port + '/api/v1/research/page', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://publisher.example/article' }),
      signal: controller.signal,
    }).catch((error) => error);
    await dnsStarted;
    controller.abort();
    await request;
    await Promise.race([
      dnsCancelled,
      new Promise((_, reject) => setTimeout(
        () => reject(new Error('HTTP disconnect did not cancel the active DNS resolver.')),
        1_000,
      )),
    ]);
    assert.equal(cancelCalls, 1, 'the actual page service resolver must be cancelled exactly once');
    assert.equal(httpsCalls, 0, 'the pinned HTTPS fetch must not start after DNS cancellation');
  } finally {
    await new Promise((resolve) => isolatedServer.close(resolve));
  }
});


test('all external research query routes reject GET and preserve read-only status GET', async () => {
  const providerCalls = [];
  const telemetryEvents = [];
  const isolatedServer = createDarkFinmoServer({
    htmlPath: join(HERE, 'test-fixtures', 'index.html'),
    stockIntelligence: {
      status: () => ({ feature: 'test-intelligence-status' }),
      research: async () => { providerCalls.push('intelligence'); return {}; },
    },
    worldBankData: {
      status: () => ({ provider: 'test-world-bank-status' }),
      research: async () => { providerCalls.push('world-bank'); return {}; },
    },
    webSearch: {
      status: () => ({ feature: 'test-public-search-status' }),
      search: async () => { providerCalls.push('public-search'); return {}; },
    },
    socialResearch: {
      status: () => ({ feature: 'test-social-status' }),
      search: async () => { providerCalls.push('social'); return {}; },
    },
    scholarlyResearch: {
      status: () => ({ feature: 'test-scholarly-status' }),
      search: async () => { providerCalls.push('scholarly'); return {}; },
    },
    publicSearchTelemetry: (event) => telemetryEvents.push(event),
  });
  await new Promise((resolve, reject) => {
    isolatedServer.once('error', reject);
    isolatedServer.listen(0, '127.0.0.1', resolve);
  });
  const origin = 'http://127.0.0.1:' + isolatedServer.address().port;
  try {
    for (const route of [
      '/api/v1/intelligence/search',
      '/api/v1/research/world-bank',
      '/api/v1/research/search',
      '/api/v1/research/social/search',
      '/api/v1/research/scholarly',
    ]) {
      const response = await fetch(origin + route + '?q=private%20research%20query');
      assert.equal(response.status, 405, route + ' rejects URL-query transport.');
      assert.equal(response.headers.get('allow'), 'POST', route + ' advertises POST.');
      assert.equal((await response.json()).error, 'post_required', route + ' returns a stable error.');
    }
    for (const route of [
      '/api/v1/intelligence/search/status',
      '/api/v1/research/world-bank/status',
      '/api/v1/research/search/status',
      '/api/v1/research/social/status',
      '/api/v1/research/scholarly/status',
    ]) {
      const response = await fetch(origin + route);
      assert.equal(response.status, 200, route + ' remains a read-only GET endpoint.');
    }
    assert.deepEqual(providerCalls, [], 'Rejected GET requests must never reach a provider.');
    assert.deepEqual(telemetryEvents, [], 'Rejected GET requests must not enter search provider telemetry.');
  } finally {
    await new Promise((resolve) => isolatedServer.close(resolve));
  }
});

test('public search emits request telemetry without query text or source content', async () => {
  const events = [];
  const secretQuery = 'confidential-owner-search-needle-20261228';
  const secretSnippet = 'private page excerpt must not enter telemetry';
  const secretUrl = 'https://example.com/private-research-record';
  const secretSourceName = 'private provider display name must not enter telemetry';
  const secretSourceSnippet = 'private provider snippet must not enter telemetry';
  const webSearch = {
    status: () => ({ provider: 'test-search' }),
    search: async (query) => {
      if (query === 'trigger-known-search-failure') {
        const error = new Error('Provider detail must not be logged.');
        error.code = 'search_node_no_results';
        error.statusCode = 503;
        throw error;
      }
      if (query === 'trigger-internal-failure') {
        throw new Error('Private internal exception detail must not be logged.');
      }
      return {
        provider: 'Free public RSS search',
        resultCount: 1,
        searchSourceCount: 2,
        searchAttemptCount: 3,
        withheldLowRelevanceCount: 4,
        searchSources: [
          {
            id: 'searxng-alpha-example-test',
            name: secretSourceName,
            status: 'unavailable',
            resultCount: 0,
            url: secretUrl,
            snippet: secretSourceSnippet,
          },
          { id: 'duckduckgo-html', name: 'DuckDuckGo HTML', status: 'ok', resultCount: 1 },
          { id: 'unsafe<script>', name: secretSourceName, status: 'ok', resultCount: 1 },
          { id: 'searxng-invalid-count', status: 'ok', resultCount: 999 },
        ],
        cache: { hit: false, ageSeconds: 0 },
        results: [{
          title: 'Private result title',
          url: secretUrl,
          snippet: secretSnippet,
        }],
      };
    },
  };
  const isolatedServer = createDarkFinmoServer({
    htmlPath: join(HERE, 'test-fixtures', 'index.html'),
    webSearch,
    publicSearchTelemetry: (event) => {
      events.push(event);
      throw new Error('Telemetry sink unavailable.');
    },
  });
  await new Promise((resolve, reject) => {
    isolatedServer.once('error', reject);
    isolatedServer.listen(0, '127.0.0.1', resolve);
  });
  const address = isolatedServer.address();
  const base = 'http://127.0.0.1:' + address.port;
  try {
    const success = await postPublicSearch(base, secretQuery);
    assert.equal(success.status, 200);
    const body = await success.json();
    assert.equal(body.results[0].url, secretUrl);

    const failure = await postPublicSearch(base, 'trigger-known-search-failure');
    assert.equal(failure.status, 503);
    assert.equal((await failure.json()).error, 'search_node_no_results');

    const internalFailure = await postPublicSearch(base, 'trigger-internal-failure');
    assert.equal(internalFailure.status, 500);
    assert.equal((await internalFailure.json()).error, 'internal_error');

    assert.equal(events.length, 3);
    const [successEvent, failureEvent, internalFailureEvent] = events;
    assert.equal(successEvent.event, 'public_search_request');
    assert.equal(successEvent.method, 'POST');
    assert.equal(successEvent.route, '/api/v1/research/search');
    assert.equal(successEvent.outcome, 'success');
    assert.equal(successEvent.responseStatus, 200);
    assert.equal(successEvent.provider, 'Free public RSS search');
    assert.equal(successEvent.resultCount, 1);
    assert.equal(successEvent.searchSourceCount, 2);
    assert.equal(successEvent.searchAttemptCount, 3);
    assert.equal(successEvent.withheldLowRelevanceCount, 4);
    assert.deepEqual(successEvent.sourceOutcomes, [
      { id: 'searxng-alpha-example-test', status: 'unavailable', resultCount: 0 },
      { id: 'duckduckgo-html', status: 'ok', resultCount: 1 },
    ], 'only sanitized adapter IDs, outcome enums and bounded counts may enter request telemetry');
    assert.equal(successEvent.cacheHit, false);
    assert.match(successEvent.requestId, /^[a-f0-9]{16}$/);
    assert.equal(Number.isFinite(Date.parse(successEvent.occurredAt)), true);
    assert.equal(Number.isSafeInteger(successEvent.durationMs), true);

    assert.equal(failureEvent.outcome, 'search_node_no_results');
    assert.equal(failureEvent.responseStatus, 503);
    assert.equal(failureEvent.resultCount, null);
    assert.equal(failureEvent.provider, null);

    assert.equal(internalFailureEvent.outcome, 'internal_error');
    assert.equal(internalFailureEvent.responseStatus, 500);
    assert.equal(internalFailureEvent.resultCount, null);
    assert.equal(internalFailureEvent.provider, null);

    const serialized = JSON.stringify(events);
    assert.equal(serialized.includes(secretQuery), false);
    assert.equal(serialized.includes('Private result title'), false);
    assert.equal(serialized.includes(secretSnippet), false);
    assert.equal(serialized.includes(secretUrl), false);
    assert.equal(serialized.includes(secretSourceName), false);
    assert.equal(serialized.includes(secretSourceSnippet), false);
    assert.equal(serialized.includes('unsafe<script>'), false);
    assert.equal(serialized.includes('Provider detail must not be logged.'), false);
    assert.equal(serialized.includes('Private internal exception detail must not be logged.'), false);
  } finally {
    await new Promise((resolve) => isolatedServer.close(resolve));
  }
});


test('legacy GET public-search queries are rejected before provider dispatch', async () => {
  let searchCalls = 0;
  const telemetryEvents = [];
  const isolatedServer = createDarkFinmoServer({
    htmlPath: join(HERE, 'test-fixtures', 'index.html'),
    webSearch: {
      status: () => ({ status: 'test' }),
      search: async () => {
        searchCalls += 1;
        return { results: [], provider: 'must-not-run', retrievedAt: new Date().toISOString() };
      },
    },
    publicSearchTelemetry: (event) => telemetryEvents.push(event),
  });
  await new Promise((resolve, reject) => {
    isolatedServer.once('error', reject);
    isolatedServer.listen(0, '127.0.0.1', resolve);
  });
  const address = isolatedServer.address();
  try {
    const response = await fetch(
      'http://127.0.0.1:' + address.port + '/api/v1/research/search?q=private%20legacy%20query',
    );
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'POST');
    assert.deepEqual(await response.json(), {
      error: 'post_required',
      message: 'Public search queries must be sent in a POST JSON body, not a URL query parameter.',
    });
    assert.equal(searchCalls, 0, 'A query-bearing GET must never reach a public search provider.');
    assert.deepEqual(telemetryEvents, [], 'Rejected legacy GET requests must not enter provider telemetry.');
  } finally {
    await new Promise((resolve) => isolatedServer.close(resolve));
  }
});

test('free web search route returns a retryable capacity response when distinct-search slots are full', async () => {
  const response = await postPublicSearch(baseUrl, 'busy');
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, 'search_busy');
  assert.match(body.message, /retry when a public search slot is available/i);
  assert.equal(body.apiKeyRequired, false);
  assert.equal(body.fallbackAvailable, true);
});

test('free web search route returns linked public search results without API keys', async () => {
  const r = await postPublicSearch(baseUrl, 'NSE risk');
  const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.apiKeyRequired, false);
  assert.equal(b.provider, 'SearXNG public metasearch');
  assert.equal(b.results[0].url, 'https://example.com/research');
  assert.equal(b.retrievedAt, '2026-10-16T12:00:00.000Z');
  assert.equal(b.results[0].retrievedAt, b.retrievedAt);
  assert.equal(b.results[0].publicationDateStatus, 'not_provided');
});
test('free web search route passes through requested time range', async () => {
  const r = await postPublicSearch(baseUrl, 'NSE news', 'month');
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.timeRange, 'month');
  assert.equal(b.results[0].retrievedAt, b.retrievedAt);
});
test('free web search route rejects unsupported time range', async () => {
  const r = await postPublicSearch(baseUrl, 'NSE', 'week');
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'invalid_time_range');
});
test('free web search route rejects short queries and exposes direct fallbacks', async () => {
  const bad = await postPublicSearch(baseUrl, 'x');
  assert.equal(bad.status, 400); assert.equal((await bad.json()).error, 'invalid_query');
  const status = await fetch(baseUrl + '/api/v1/research/search/status');
  const s = await status.json();
  assert.equal(status.status, 200); assert.equal(s.apiKeyRequired, false);
  assert.ok(s.directFallbacks.some((x) => x.name === 'Google'));
});
test('free web search route degrades safely when public nodes are unavailable', async () => {
  const r = await postPublicSearch(baseUrl, 'offline');
  const b = await r.json();
  assert.equal(r.status, 503); assert.equal(b.fallbackAvailable, true);
});
test('World Bank macro research route exposes no-key source status', async () => {
  const response = await fetch(baseUrl + '/api/v1/research/world-bank/status');
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.provider, 'World Bank Indicators API v2');
  assert.equal(body.authenticationRequired, false);
  assert.equal(body.annualSeries, true);
});

test('World Bank macro research route returns structured annual observations', async () => {
  const response = await postResearchJson(baseUrl, '/api/v1/research/world-bank', { query: 'India GDP growth' });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.provider, 'World Bank Indicators API v2');
  assert.equal(body.series[0].country.code, 'IND');
  assert.equal(body.series[0].observations[0].year, '2024');
  assert.equal(body.series[0].observations[0].value, 6.5);
});

test('World Bank macro research route rejects short queries', async () => {
  const response = await postResearchJson(baseUrl, '/api/v1/research/world-bank', { query: 'x' });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.error, 'invalid_query');
});

test('equity source registry clearly marks daily-only data mode', async () => {
  const r = await fetch(baseUrl + '/api/v1/equities/sources');
  const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.provider.id, 'alpha-vantage-daily');
  assert.equal(b.status, 'configured_but_not_yet_live_verified');
});
test('equity daily endpoint returns timestamped observations and explicitly abstains', async () => {
  const r = await fetch(baseUrl + '/api/v1/equities/daily?symbol=ibm');
  const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.symbol, 'IBM');
  assert.equal(b.latestBarDate, '2026-10-15'); assert.equal(b.observations[0].close, 104);
  assert.equal(b.forecastGenerated, false); assert.equal(b.decision, 'abstain');
  assert.equal(b.retrievedAt, '2026-10-16T11:59:59.000Z');
});
test('equity daily endpoint rejects an unsupported symbol with controlled status', async () => {
  const r = await fetch(baseUrl + '/api/v1/equities/daily?symbol=NOPE');
  assert.equal(r.status, 400); assert.equal((await r.json()).error, 'invalid_symbol');
});
test('free delayed US market-history route returns derived metrics, provenance and no raw prices', async () => {
  const r = await fetch(baseUrl + '/api/v1/market/history-summary?symbol=AAPL');
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.provider, 'GetMarketHistory');
  assert.equal(b.symbol, 'AAPL');
  assert.equal(b.dataset, 'stocks/us');
  assert.equal(b.dataMode, 'historical_daily_derived_summary');
  assert.equal(b.interval, '1d');
  assert.equal(b.sample.freshnessStatus, 'delayed');
  assert.equal(b.metrics.windowReturnPct, 2.5);
  assert.equal(b.metrics.dailyReturnStdDevPct, 0.23);
  assert.equal(b.provenance.source.rightsStatus, 'terms_permitted_derived_outputs');
  assert.equal(b.rawSeriesIncluded, false);
  assert.equal(b.rawBarsReturnedToClient, false);
  assert.equal(b.forecastGenerated, false);
  assert.equal(b.decision, 'abstain');
  assert.equal('bars' in b, false);
  assert.equal('observations' in b, false);
  assert.equal('close' in b, false);
  assert.equal('volume' in b, false);
});
test('free market-history route returns a controlled rate-limit response', async () => {
  const r = await fetch(baseUrl + '/api/v1/market/history-summary?symbol=RATE');
  const b = await r.json();
  assert.equal(r.status, 429);
  assert.equal(b.error, 'local_request_interval');
  assert.equal(b.rawSeriesIncluded, false);
  assert.equal(b.rawBarsReturnedToClient, false);
  assert.equal(b.forecastGenerated, false);
});
test('free market-history route withholds a future-dated provider response', async () => {
  const r = await fetch(baseUrl + '/api/v1/market/history-summary?symbol=FUTURE');
  const b = await r.json();
  assert.equal(r.status, 502);
  assert.equal(b.error, 'future_upstream_timestamp');
  assert.equal(b.rawSeriesIncluded, false);
  assert.equal(b.rawBarsReturnedToClient, false);
  assert.equal(b.forecastGenerated, false);
});
test('free delayed market-history route rejects Indian tickers outside the US dataset', async () => {
  const r = await fetch(baseUrl + '/api/v1/market/history-summary?symbol=TCS');
  const b = await r.json();
  assert.equal(r.status, 404);
  assert.equal(b.error, 'unsupported_symbol');
  assert.equal(b.forecastGenerated, false);
  assert.equal(b.rawSeriesIncluded, false);
  assert.equal(b.rawBarsReturnedToClient, false);
});
test('free market-history source registry documents dataset, actual freshness and derived-only rights', async () => {
  const r = await fetch(baseUrl + '/api/v1/market/history-sources');
  const b = await r.json();
  assert.equal(r.status, 200);
  assert.equal(b.apiKeyRequired, false);
  assert.equal(b.dataset, 'stocks/us');
  assert.equal(b.maximumBars, 100);
  assert.equal(b.providerAddressLimitSeconds, 30);
  assert.equal(b.singleInstanceRateLimiter, true);
  assert.equal('minimumSourceDelayHours' in b, false);
  assert.equal(b.rawBarsReturnedToClient, false);
  assert.equal(b.rawRedistributionAllowed, false);
  assert.equal(b.derivedWorksPermitted, true);
  assert.equal(b.rightsStatus, 'terms_permitted_derived_outputs');
});
test('public market quote route returns source status without creating a forecast', async () => {
  const r = await fetch(baseUrl + '/api/v1/market/quote?symbol=BTC-USD');
  const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.status, 'corroborated'); assert.equal(b.indicativePrice, 100.1);
  assert.equal(b.retrievedAt, '2026-10-16T12:00:00.000Z'); assert.equal(b.checkedAt, '2026-10-16T12:00:00.000Z');
  assert.equal(b.forecastGenerated, false); assert.equal(b.decision, 'abstain');
});
test('public quote route returns a permission-pending 503 without leaking a price', async () => {
  const r = await fetch(baseUrl + '/api/v1/market/quote?symbol=ETH-USD');
  const b = await r.json();
  assert.equal(r.status, 503);
  assert.equal(b.error, 'market_data_rights_unverified');
  assert.equal(b.displayEnabled, false);
  assert.equal(b.forecastGenerated, false);
});
test('market quote route rejects unsupported symbols', async () => {
  const r = await fetch(baseUrl + '/api/v1/market/quote?symbol=RELIANCE');
  assert.equal(r.status, 400); assert.equal((await r.json()).error, 'unsupported_symbol');
});
test('market sources route reports supported coverage and limitations', async () => {
  const r = await fetch(baseUrl + '/api/v1/market/sources'); const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.coverage.equities, 'historical_daily_configured');
  assert.deepEqual(b.coverage.supportedSymbols, ['BTC-USD', 'ETH-USD']);
  assert.equal(b.equityHistory.provider.name, 'Alpha Vantage');
});
test('series endpoint calculates descriptive values from caller-supplied prices', async () => {
  const points = Array.from({ length: 25 }, (_, i) => ({ timestamp: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), close: 100 + i }));
  const r = await fetch(baseUrl + '/api/v1/analysis/series', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbol: 'TEST', points }) });
  const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.source, 'user_supplied'); assert.equal(b.sourceVerified, false);
  assert.equal(b.observations, 25); assert.ok(Math.abs(b.totalReturnPct - 24) < 1e-9);
  assert.equal(b.forecast.status, 'not_generated'); assert.equal(b.decision, 'abstain');
});
test('series endpoint returns precise validation errors', async () => {
  const r = await fetch(baseUrl + '/api/v1/analysis/series', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbol: 'TEST', points: [{ timestamp: '2026-01-01T00:00:00Z', close: 1 }] }) });
  assert.equal(r.status, 400); assert.equal((await r.json()).error, 'insufficient_observations');
});
test('analysis validates symbol', async () => {
  const r = await fetch(baseUrl + '/api/v1/analysis', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbol: '' }) });
  assert.equal(r.status, 400); assert.equal((await r.json()).error, 'invalid_symbol');
});
test('analysis rejects unsupported horizons', async () => {
  const r = await fetch(baseUrl + '/api/v1/analysis', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbol: 'AAPL', horizon: '100 years' }) });
  assert.equal(r.status, 400); assert.equal((await r.json()).error, 'invalid_horizon');
});
test('forecast storage fails closed without durable user-scoped storage', async () => {
  const r = await fetch(baseUrl + '/api/v1/forecasts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbol: 'NIFTY 50' }) });
  const b = await r.json(); assert.equal(r.status, 503); assert.equal(b.capability, 'forecast_journal'); assert.equal(b.generated, false);
});
test('malformed JSON gets a controlled client error', async () => {
  const r = await fetch(baseUrl + '/api/v1/analysis', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad json' });
  assert.equal(r.status, 400); assert.equal((await r.json()).error, 'invalid_request');
});
test('unknown API routes return 404 with security headers', async () => {
  const r = await fetch(baseUrl + '/api/private/debug'); const b = await r.json();
  assert.equal(r.status, 404); assert.equal(b.error, 'not_found'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('x-frame-options'), 'DENY');
});

test('CSP allows only configured HTTPS Neon origins and defaults to same-origin', () => {
  const lockedDown = buildContentSecurityPolicy({});
  assert.match(lockedDown, /connect-src 'self' http:\/\/127\.0\.0\.1:11434 http:\/\/localhost:11434/);
  assert.match(lockedDown, /wss:\/\/ws\.kraken\.com/, "the documented user-started public research WebSocket must be allowed by CSP");
  assert.doesNotMatch(lockedDown, /neonauth|apirest|attacker/);
  assert.ok(lockedDown.includes("script-src 'self' 'wasm-unsafe-eval' https://esm.run"));
  assert.doesNotMatch(lockedDown, /script-src[^;]*unsafe-inline/);
  const noncePolicy = buildContentSecurityPolicy({}, "test-nonce-1234");
  assert.match(noncePolicy, /script-src 'self' 'nonce-test-nonce-1234' 'wasm-unsafe-eval'/);
  const invalidNoncePolicy = buildContentSecurityPolicy({}, "bad nonce;");
  assert.doesNotMatch(invalidNoncePolicy, /nonce-bad/);
  assert.match(lockedDown, /worker-src 'self' blob:/);
  assert.match(lockedDown, /https:\/\/huggingface\.co/);

  const configured = buildContentSecurityPolicy({
    VITE_NEON_AUTH_URL: 'https://auth-validation.example.test/neondb/auth',
    VITE_NEON_DATA_API_URL: 'https://data-validation.example.test/neondb/rest/v1'
  });
  assert.match(configured, /connect-src 'self' http:\/\/127\.0\.0\.1:11434 http:\/\/localhost:11434 wss:\/\/ws\.kraken\.com https:\/\/api\.kraken\.com https:\/\/auth-validation\.example\.test https:\/\/data-validation\.example\.test/);
  assert.doesNotMatch(configured, /attacker\.example/);

  const rejectsUnsafe = buildContentSecurityPolicy({
    VITE_NEON_AUTH_URL: 'http://insecure.example.test/auth',
    VITE_NEON_DATA_API_URL: 'https://user:password@private.example.test/rest'
  });
  assert.match(rejectsUnsafe, /connect-src 'self' http:\/\/127\.0\.0\.1:11434 http:\/\/localhost:11434/);
  assert.doesNotMatch(rejectsUnsafe, /insecure\.example|private\.example/);
});

test('website root serves the app and CSP headers', async () => {
  const r = await fetch(baseUrl + '/'); const b = await r.text();
  assert.equal(r.status, 200); assert.match(b, /DarkFinmo/); assert.match(b, /DEMO DATA/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});


test('browser inference worker CSP permits only same-origin scripts and required public model hosts', () => {
  const policy = buildBrowserInferenceWorkerContentSecurityPolicy();
  assert.match(policy, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.ok(policy.includes("connect-src 'self' https://huggingface.co"));
  assert.ok(policy.includes("https://cdn-lfs.huggingface.co"));
  assert.ok(policy.includes("https://cas-bridge.xethub.hf.co"));
  assert.ok(policy.includes("https://cas-server.xethub.hf.co"));
  assert.ok(policy.includes("https://cas-server.xethub-eu.hf.co"));
  assert.ok(policy.includes("https://transfer.xethub-eu.hf.co"));
  assert.ok(policy.includes("https://cdn-lfs-us-1.hf.co"));
  assert.ok(policy.includes("https://us-east-1.aws.cdn.hf.co"));
  assert.ok(policy.includes("https://asia-southeast1.us.gcp.cdn.hf.co"));
  assert.doesNotMatch(policy, /unsafe-inline|esm\\.run/);
});
