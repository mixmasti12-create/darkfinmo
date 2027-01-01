import { createServer as nodeCreateServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createNeonSessionVerifier, readBearerToken, createConnectorSecretVault, decodeConnectorEncryptionKey } from './connector-security.mjs';
import { createPostgresConnectorStore } from './connector-postgres-store.mjs';
import { createGithubAppOAuthService } from './github-app-oauth.mjs';
import { createGithubAppReadOnlyAdapter } from './github-app-adapter.mjs';
import { createRenderReadOnlyAdapter } from './render-api-adapter.mjs';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { basename, dirname, extname, join } from 'node:path';
import { analyzeCloseSeries } from './series-analysis.mjs';
import { createMarketDataService } from './market-data.mjs';
import { createEquityDataService } from './equity-data.mjs';
import { createFreeWebSearchService } from './web-search.mjs';
import { assertEntityCoreExternalResearchQuerySafe, assertEntityCoreExternalResearchHashtagsSafe } from './src/entity-core-external-query-safety.mjs';
import { createResearchPageService } from './research-page.mjs';
import { createSocialResearchService } from './social-research.mjs';
import { createScholarlyResearchService } from './scholarly-research.mjs';
import { createMarketHistoryPreviewService } from './market-history-preview.mjs';
import { createStockIntelligenceService } from './stock-intelligence.mjs';
import { createSecCompanyFactsService } from './sec-company-facts.mjs';
import { createWorldBankDataService } from './world-bank-data.mjs';
import { buildContentSecurityPolicy, buildBrowserInferenceWorkerContentSecurityPolicy } from './content-security-policy.mjs';
import { getExchangeCalendarContext, getRegularSessionContext, listExchangeCalendarCoverage, listExchangeMaster, listInstrumentMaster, MARKET_CALENDAR_LIMITATIONS, EXCHANGE_MASTER_SCHEMA_VERSION } from './market-instruments.mjs';
import { getMarketSegmentCalendarContext, listMarketSegmentCalendarCoverage } from './market-segment-calendars.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_BODY_BYTES = 16 * 1024;

const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-store'
});
function sendJson(res, status, body, extraHeaders = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...extraHeaders, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const err = new Error('Request body exceeds the allowed size.');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (size === 0) return {};
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch {
    const err = new Error('Request body must be valid JSON.');
    err.statusCode = 400;
    throw err;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    const err = new Error('Request body must be a JSON object.');
    err.statusCode = 400;
    throw err;
  }
  return body;
}
function unavailable(res, capability, message) {
  sendJson(res, 503, { error: 'capability_not_configured', capability, message, generated: false, liveDataConnected: false });
}
async function readBuildReleaseManifest() {
  try {
    const parsed = JSON.parse(await readFile(join(HERE, 'dist', 'release-manifest.json'), 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
      || typeof parsed.commit !== 'string' || !/^[a-f0-9]{40}$/i.test(parsed.commit)) return null;
    return {
      branch: typeof parsed.branch === 'string' && parsed.branch.trim() ? parsed.branch.trim() : null,
      commit: parsed.commit.toLowerCase(),
      builtAt: typeof parsed.builtAt === 'string' && Number.isFinite(Date.parse(parsed.builtAt))
        ? new Date(parsed.builtAt).toISOString() : null,
    };
  } catch {
    return null;
  }
}
export function createDarkFinmoServer(options = {}) {
  const htmlPath = options.htmlPath || join(HERE, 'index.html');
  const marketData = options.marketData || createMarketDataService(options.marketDataOptions);
  const equityData = options.equityData || createEquityDataService(options.equityDataOptions);
  const webSearch = options.webSearch || createFreeWebSearchService(options.webSearchOptions);
  const publicSearchTelemetry = typeof options.publicSearchTelemetry === 'function'
    ? options.publicSearchTelemetry
    : (event) => console.info(JSON.stringify(event));
  const emitPublicSearchTelemetry = (event) => {
    try { publicSearchTelemetry(event); } catch { /* Telemetry must never break public research. */ }
  };
  const researchPage = options.researchPage || createResearchPageService(options.researchPageOptions);
  const socialResearch = options.socialResearch || createSocialResearchService(options.socialResearchOptions);
  const scholarlyResearch = options.scholarlyResearch || createScholarlyResearchService(options.scholarlyResearchOptions);
  const marketHistory = options.marketHistory || createMarketHistoryPreviewService(options.marketHistoryOptions);
  const secCompanyFacts = options.secCompanyFacts || createSecCompanyFactsService(options.secCompanyFactsOptions);
  const worldBankData = options.worldBankData || createWorldBankDataService(options.worldBankDataOptions);
  const stockIntelligence = options.stockIntelligence || createStockIntelligenceService({
    instrumentLookup: options.instrumentLookup,
    webSearch,
    marketHistory,
    fundamentals: secCompanyFacts,
    now: options.now,
  });
  const sourceBackupToken = options.sourceBackupToken ?? (process.env.DARKFINMO_SOURCE_BACKUP_TOKEN || '');
  const neonAuthBaseUrl = (process.env.DARKFINMO_NEON_AUTH_BASE_URL || process.env.NEON_AUTH_BASE_URL || '').trim();
  const neonAuthBase = neonAuthBaseUrl ? new URL(neonAuthBaseUrl) : null;
  if (neonAuthBase && (neonAuthBase.protocol !== 'https:' || neonAuthBase.username || neonAuthBase.password)) {
    throw new Error('DarkFinMo server-side Neon Auth base URL must be credential-free HTTPS.');
  }
  const neonAuthAudience = neonAuthBase ? neonAuthBase.toString().replace(/\/+$/, '') : '';
  const connectorSessionVerifier = options.connectorSessionVerifier || createNeonSessionVerifier({
    jwksUrl: (process.env.DARKFINMO_NEON_AUTH_JWKS_URL || process.env.NEON_AUTH_JWKS_URL || '').trim()
      || (neonAuthAudience ? neonAuthAudience + '/.well-known/jwks.json' : ''),
    issuer: (process.env.DARKFINMO_NEON_AUTH_ISSUER || '').trim() || (neonAuthBase ? neonAuthBase.origin : ''),
    expectedAudiences: neonAuthAudience ? [neonAuthAudience] : [],
  });

  const connectorDatabaseUrl = (process.env.DARKFINMO_CONNECTOR_DATABASE_URL || '').trim();
  let connectorPool = options.connectorPool || null;
  let ownsConnectorPool = false;
  if (!connectorPool && connectorDatabaseUrl) {
    let dbUrl;
    try { dbUrl = new URL(connectorDatabaseUrl); }
    catch { throw new Error('DARKFINMO_CONNECTOR_DATABASE_URL must be a valid Postgres connection URL.'); }
    if (!['postgres:', 'postgresql:'].includes(dbUrl.protocol)
      || !dbUrl.hostname || decodeURIComponent(dbUrl.username) !== 'darkfinmo_connector_login'
      || !dbUrl.password) {
      throw new Error('Connector database URL must use the restricted darkfinmo_connector_login account.');
    }
    const Pool = options.Pool || pg.Pool;
    if (typeof Pool !== 'function') throw new Error('Postgres connector pool is unavailable.');
    connectorPool = new Pool({
      connectionString: connectorDatabaseUrl,
      ssl: { rejectUnauthorized: true },
      max: 3,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      application_name: 'darkfinmo-connector-service',
    });
    ownsConnectorPool = true;
  }
  const connectorStore = options.connectorStore
    || (connectorPool ? createPostgresConnectorStore({ pool: connectorPool }) : null);
  let connectorVault = options.connectorVault || null;
  const encryptionKeyText = (process.env.DARKFINMO_CONNECTOR_ENCRYPTION_KEY || '').trim();
  if (!connectorVault && encryptionKeyText) {
    connectorVault = createConnectorSecretVault({
      key: decodeConnectorEncryptionKey(encryptionKeyText),
      keyVersion: (process.env.DARKFINMO_CONNECTOR_KEY_VERSION || 'v1').trim() || 'v1',
    });
  }
  const stateSigningKeyText = (process.env.DARKFINMO_GITHUB_OAUTH_STATE_SIGNING_KEY || '').trim();
  const githubOAuthService = options.githubOAuthService || (
    connectorStore && connectorVault
    && process.env.DARKFINMO_GITHUB_APP_CLIENT_ID
    && process.env.DARKFINMO_GITHUB_APP_CLIENT_SECRET
    && process.env.DARKFINMO_GITHUB_OAUTH_CALLBACK_URL
    && process.env.DARKFINMO_PUBLIC_APP_URL
    && stateSigningKeyText
      ? createGithubAppOAuthService({
          clientId: process.env.DARKFINMO_GITHUB_APP_CLIENT_ID,
          clientSecret: process.env.DARKFINMO_GITHUB_APP_CLIENT_SECRET,
          callbackUrl: process.env.DARKFINMO_GITHUB_OAUTH_CALLBACK_URL,
          publicAppUrl: process.env.DARKFINMO_PUBLIC_APP_URL,
          stateSigningKey: decodeConnectorEncryptionKey(stateSigningKeyText),
          store: connectorStore,
          vault: connectorVault,
        })
      : null
  );

  const githubRepositoryAdapter = options.githubRepositoryAdapter
    || (githubOAuthService ? createGithubAppReadOnlyAdapter() : null);

  const renderRepositoryAdapter = options.renderAdapter || createRenderReadOnlyAdapter(options.renderAdapterOptions);
  const renderPublicAppUrl = String(options.publicAppUrl || process.env.DARKFINMO_PUBLIC_APP_URL || '').trim();
  let renderPublicAppOrigin = '';
  try {
    const parsedRenderPublicUrl = new URL(renderPublicAppUrl);
    if (parsedRenderPublicUrl.protocol === 'https:' && !parsedRenderPublicUrl.username && !parsedRenderPublicUrl.password
      && !parsedRenderPublicUrl.search && !parsedRenderPublicUrl.hash) renderPublicAppOrigin = parsedRenderPublicUrl.origin;
  } catch { /* Missing or invalid public origin keeps the connector unavailable. */ }
  const renderConnectorAvailable = Boolean(connectorStore && connectorVault && connectorSessionVerifier && renderPublicAppOrigin);

  async function resolveRenderApiKey(userId, workspaceId) {
    if (!renderConnectorAvailable) {
      const error = new Error('Render connector storage is not configured.');
      error.statusCode = 503;
      throw error;
    }
    const record = await connectorStore.getEncryptedSecret({
      userId, connectorId: 'render', resourceId: workspaceId, secretKind: 'render_api_key',
    });
    if (!record?.encrypted_record) {
      const error = new Error('Render workspace is not connected.');
      error.statusCode = 404;
      throw error;
    }
    return connectorVault.open(record.encrypted_record, {
      ownerId: userId, connectorId: 'render', resourceId: workspaceId,
    });
  }

  function hasRenderAppOrigin(req) {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    return Boolean(origin && renderPublicAppOrigin && origin === renderPublicAppOrigin);
  }

  async function createSelectedRenderContext(userId, serviceId) {
    if (!renderConnectorAvailable || !renderRepositoryAdapter) {
      const error = new Error('Render connector is not configured.');
      error.statusCode = 503;
      throw error;
    }
    const link = await connectorStore.getConnectorLink({ userId, connectorId: 'render' });
    if (!link || link.connection_state !== 'connected_read_only' || !Array.isArray(link.selected_resources)
      || !link.selected_resources.includes(serviceId)) {
      const error = new Error('Render service is not selected for this account.');
      error.statusCode = 403;
      throw error;
    }
    const workspaceId = link.provider_account_id;
    if (typeof workspaceId !== 'string' || !/^tea-[A-Za-z0-9_-]{3,80}$/.test(workspaceId)) {
      const error = new Error('The linked Render workspace is unavailable.');
      error.statusCode = 401;
      throw error;
    }
    const apiKey = await resolveRenderApiKey(userId, workspaceId);
    return { link, workspaceId, apiKey };
  }

  async function createSelectedGithubReader(userId, repositoryId) {
    if (!githubOAuthService || !connectorStore || !githubRepositoryAdapter) {
      const error = new Error('GitHub repository reader is not configured.');
      error.statusCode = 503;
      throw error;
    }
    const repository = await githubOAuthService.getSelectedRepository({ userId, repositoryId });
    const link = await connectorStore.getConnectorLink({ userId, connectorId: 'github' });
    const githubUserId = Number(link?.provider_account_id);
    if (!Number.isSafeInteger(githubUserId) || githubUserId < 1) {
      const error = new Error('The linked GitHub account is unavailable.');
      error.statusCode = 401;
      throw error;
    }
    return githubRepositoryAdapter.createRepositoryReader({
      userId,
      githubUserId,
      repository,
      assertRepositoryGrant: async (grant) => {
        const allowed = await connectorStore.assertRepositoryGrant(grant);
        if (!allowed) throw new Error('Repository grant is no longer active.');
      },
      resolveUserAccessToken: (identity) => githubOAuthService.resolveUserAccessToken(identity),
    });
  }

  function hasGithubAppOrigin(req) {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    return Boolean(githubOAuthService && origin
      && origin === new URL(githubOAuthService.redirectUrl('connected')).origin);
  }

  async function authenticateConnectorRequest(req, res) {
    const token = readBearerToken(req.headers.authorization);
    if (!token) {
      sendJson(res, 401, { error: 'unauthorized', message: 'A signed-in account session is required.' });
      return null;
    }
    if (typeof connectorSessionVerifier !== 'function') {
      sendJson(res, 503, { error: 'connector_auth_not_configured', message: 'Server-side account verification is not configured.' });
      return null;
    }
    try {
      const session = await connectorSessionVerifier(token);
      if (!session || typeof session.userId !== 'string' || !session.userId.trim()) {
        sendJson(res, 401, { error: 'unauthorized', message: 'The account session is invalid or expired. Sign in again.' });
        return null;
      }
      return session;
    } catch (error) {
      if (error?.statusCode === 503) {
        sendJson(res, 503, { error: 'auth_provider_unavailable', message: 'The account verification service is temporarily unavailable.' });
      } else {
        sendJson(res, 401, { error: 'unauthorized', message: 'The account session is invalid or expired. Sign in again.' });
      }
      return null;
    }
  }

  const server = nodeCreateServer(async (req, res) => {
    const requestUrl = new URL(req.url || '/', 'http://localhost');
    const path = requestUrl.pathname;
    try {
      if (req.method === 'GET' && path.startsWith('/assets/')) {
        const assetName = path.slice('/assets/'.length);
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(assetName) || assetName.includes('..')) {
          sendJson(res, 404, { error: 'not_found', message: 'Asset not found.' });
          return;
        }
        let asset;
        try {
          asset = await readFile(join(HERE, 'dist', 'assets', assetName));
        } catch (error) {
          if (error && error.code === 'ENOENT') {
            sendJson(res, 404, { error: 'not_found', message: 'Asset not found.' });
            return;
          }
          throw error;
        }
        const contentType = ({
          '.js': 'text/javascript; charset=utf-8',
          '.mjs': 'text/javascript; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.svg': 'image/svg+xml',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.woff': 'font/woff',
          '.woff2': 'font/woff2',
          '.ttf': 'font/ttf',
          '.otf': 'font/otf'
        })[extname(assetName).toLowerCase()] || 'application/octet-stream';
        const isBrowserInferenceWorker = assetName.startsWith('browser-local-inference.worker-') || assetName.startsWith('browser-model-inference.worker-');
        const assetCsp = isBrowserInferenceWorker
          ? buildBrowserInferenceWorkerContentSecurityPolicy()
          : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'";
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': contentType,
          'Content-Security-Policy': assetCsp
        });
        res.end(asset);
        return;
      }
      if (req.method === 'GET' && path === '/') {
        let html;
        if (!options.htmlPath) {
          try {
            html = (await readFile(join(HERE, 'dist', 'index.html'))).toString('utf8');
          } catch (error) {
            if (!error || error.code !== 'ENOENT') throw error;
            unavailable(res, 'production_build', 'The production application build is unavailable. No fallback demo application is served.');
            return;
          }
        } else {
          html = (await readFile(htmlPath)).toString('utf8');
        }
        const moduleTag = '<script type="module" src="/mobile-nav.mjs"></script>';
        const enhancedHtml = html.includes(moduleTag) ? html : /<\/body>/i.test(html)
          ? html.replace(/<\/body>/i, moduleTag + '\n</body>')
          : html + moduleTag;
        const scriptNonce = randomBytes(18).toString('base64');
        const nonceHtml = enhancedHtml.replace(
          /<script\b(?![^>]*\bsrc\s*=)([^>]*)>/gi,
          (_openingTag, attributes) => '<script nonce="' + scriptNonce + '"' + attributes + '>',
        );
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': buildContentSecurityPolicy(process.env, scriptNonce)
        });
        res.end(nonceHtml);
        return;
      }
      if (req.method === 'GET' && ['/csv-import.mjs', '/csv-series.mjs', '/csv-chart.mjs', '/market-record.mjs', '/mobile-nav.mjs'].includes(path)) {
        const assetName = path.slice(1);
        const script = await readFile(join(HERE, assetName));
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/javascript; charset=utf-8',
          'Content-Security-Policy': "default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'" });
        res.end(script);
        return;
      }
      if (req.method === 'GET' && path === '/api/health') {
        const buildRelease = await readBuildReleaseManifest();
        const marketRegistry = marketData.getMarketDataSources();
        const cryptoDisplayEnabled = marketRegistry?.displayEnabled === true;
        const equityStatus = equityData.getStatus();
        const equityDisplayEnabled = equityStatus?.displayEnabled === true;
        const historicalUsDailyEnabled = marketHistory.getSources()?.enabled === true;
        // These are public Vite client settings, not credentials. Report configuration only:
        // client-side auth/data access still needs real sign-in and RLS verification.
        const neonAuthConfigured = Boolean(process.env.VITE_NEON_AUTH_URL?.trim());
        const neonDataApiConfigured = Boolean(process.env.VITE_NEON_DATA_API_URL?.trim());
        sendJson(res, 200, {
          service: 'darkfinmo-web', status: 'ok', mode: 'local_first_research',
          capabilities: {
            localDataAnalysis: 'available',
            localModelEvaluation: 'available',
            localScientistTools: 'available',
            historicalUsDailySummary: historicalUsDailyEnabled ? 'available' : 'disabled',
            cryptoExchangeSnapshots: cryptoDisplayEnabled ? 'permission_enabled' : 'disabled',
            dailyEquityHistory: equityDisplayEnabled ? 'permission_enabled' : equityStatus.configured ? 'blocked_pending_provider_permission' : 'api_key_required',
            validatedFinancialForecasts: 'not_configured',
            liveBrokerExecution: 'disabled'
          },
          marketData: cryptoDisplayEnabled ? 'partial_public_crypto' : 'blocked_pending_provider_permission',
          equitiesMarketData: !equityStatus.configured ? 'api_key_required' : !equityDisplayEnabled ? 'blocked_pending_provider_permission' : 'historical_daily_configured',
          equitiesProvider: 'Alpha Vantage',
          realtimeEquities: false,
          supportedCryptoPairs: cryptoDisplayEnabled ? ['BTC-USD', 'ETH-USD'] : [], forecastEngine: 'not_configured',
          persistence: neonDataApiConfigured ? 'neon_data_api_configured_not_e2e_verified' : 'not_configured', authentication: neonAuthConfigured ? 'neon_auth_configured_not_e2e_verified' : 'not_configured',
          liveTrading: false,
          release: (() => {
            const runtimeBranch = process.env.RENDER_GIT_BRANCH || null;
            const runtimeCommit = process.env.RENDER_GIT_COMMIT || null;
            const buildCommit = buildRelease?.commit || null;
            return {
              branch: buildRelease?.branch || runtimeBranch,
              commit: buildCommit || runtimeCommit,
              buildCommit,
              runtimeBranch,
              runtimeCommit,
              runtimeMatchesBuild: buildCommit && runtimeCommit ? buildCommit === runtimeCommit : null,
              builtAt: buildRelease?.builtAt || null,
            };
          })(),
          checkedAt: new Date().toISOString()
        });
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/connectors/status') {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        let githubState = 'not_configured';
        let githubLabel = null;
        let renderState = 'not_configured';
        let renderLabel = null;
        let databaseReady = false;
        let githubAvailable = false;
        let renderAvailable = false;
        if (connectorStore) {
          try {
            const readiness = await connectorStore.getConnectorReadiness({ userId: session.userId });
            databaseReady = readiness.ready === true;
            const [githubLink, renderLink] = await Promise.all([
              connectorStore.getConnectorLink({ userId: session.userId, connectorId: 'github' }),
              connectorStore.getConnectorLink({ userId: session.userId, connectorId: 'render' }),
            ]);
            if (githubLink && ['pending_installation', 'connected_read_only', 'revoked', 'error'].includes(githubLink.connection_state)) {
              githubState = githubLink.connection_state;
              githubLabel = typeof githubLink.provider_label === 'string' ? githubLink.provider_label : null;
            }
            if (renderLink && ['pending_installation', 'connected_read_only', 'revoked', 'error'].includes(renderLink.connection_state)) {
              renderState = renderLink.connection_state;
              renderLabel = typeof renderLink.provider_label === 'string' ? renderLink.provider_label : null;
            }
          } catch {
            sendJson(res, 503, { error: 'connector_storage_unavailable', message: 'Private connector storage is temporarily unavailable or not fully migrated.' });
            return;
          }
        }
        githubAvailable = Boolean(githubOAuthService && databaseReady);
        renderAvailable = Boolean(renderConnectorAvailable && databaseReady);
        if (!githubAvailable) {
          githubState = 'not_configured';
          githubLabel = null;
        }
        if (!renderAvailable) {
          renderState = 'not_configured';
          renderLabel = null;
        }
        sendJson(res, 200, {
          authentication: 'verified',
          tokenExpiresAt: Number.isFinite(session.expiresAt) ? new Date(session.expiresAt * 1000).toISOString() : null,
          connectors: {
            github: { state: githubState, access: githubAvailable && githubState === 'connected_read_only' ? 'read_only' : 'none', label: githubLabel },
            render: { state: renderState, access: renderAvailable && renderState === 'connected_read_only' ? 'read_only' : 'none', label: renderLabel },
          },
          connectorStorageReady: databaseReady,
          githubOAuthAvailable: githubAvailable,
          renderConnectorAvailable: renderAvailable,
          writeOperationsEnabled: false,
        });
        return;
      }
      if (req.method === 'POST' && path === '/api/v1/connectors/github/oauth/start') {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
        if (githubOAuthService) {
          const configuredOrigin = new URL(githubOAuthService.redirectUrl('connected')).origin;
          if (!origin || origin !== configuredOrigin) {
            sendJson(res, 403, { error: 'origin_not_allowed', message: 'GitHub connection can only start from the DarkFinMo app origin.' });
            return;
          }
        }
        if (!githubOAuthService) {
          sendJson(res, 503, { error: 'github_connector_not_configured', message: 'GitHub App credentials, vault storage or restricted connector database are not configured.' });
          return;
        }
        const started = await githubOAuthService.start({ userId: session.userId });
        sendJson(res, 200, {
          authorizationUrl: started.authorizationUrl,
          expiresInSeconds: 600,
          permissions: 'GitHub App permissions selected in the provider registration; no repository write access is used by this flow.',
        }, { 'Set-Cookie': started.setCookie });
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/connectors/github/oauth/callback') {
        if (!githubOAuthService) {
          sendJson(res, 503, { error: 'github_connector_not_configured', message: 'GitHub connection is not configured on this deployment.' });
          return;
        }
        let status = 'error';
        try {
          await githubOAuthService.complete({
            state: requestUrl.searchParams.get('state') || '',
            code: requestUrl.searchParams.get('code') || '',
            error: requestUrl.searchParams.get('error') || '',
            cookieHeader: typeof req.headers.cookie === 'string' ? req.headers.cookie : '',
          });
          status = 'connected';
        } catch {
          status = 'error';
        }
        res.writeHead(303, {
          ...SECURITY_HEADERS,
          Location: githubOAuthService.redirectUrl(status),
          'Set-Cookie': githubOAuthService.clearCookieHeader(),
        });
        res.end();
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/connectors/github/repositories') {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        if (!githubOAuthService) {
          sendJson(res, 503, { error: 'github_connector_not_configured', message: 'GitHub connection is not configured.' });
          return;
        }
        const [available, selected] = await Promise.all([
          githubOAuthService.listAccessibleRepositories({ userId: session.userId }),
          githubOAuthService.listSelectedRepositories({ userId: session.userId }),
        ]);
        sendJson(res, 200, {
          repositories: available.repositories.map((item) => ({
            id: item.id,
            owner: item.owner,
            name: item.name,
            fullName: item.fullName,
            private: item.private,
            defaultBranch: item.defaultBranch,
            description: item.description,
            updatedAt: item.updatedAt,
            url: item.url,
            installationAccount: item.installationAccount,
          })),
          selected: selected.map((item) => ({
            id: Number(item.repository_id),
            owner: item.repository_owner,
            name: item.repository_name,
            fullName: item.repository_full_name,
            selectedAt: item.selected_at,
            lastVerifiedAt: item.last_verified_at,
          })),
          truncated: available.truncated,
        });
        return;
      }
      if (req.method === 'POST' && path === '/api/v1/connectors/github/repositories/select') {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        if (!hasGithubAppOrigin(req)) {
          sendJson(res, 403, { error: 'origin_not_allowed', message: 'Repository scope can only be changed from the DarkFinMo app origin.' });
          return;
        }
        if (!githubOAuthService) {
          sendJson(res, 503, { error: 'github_connector_not_configured', message: 'GitHub connection is not configured.' });
          return;
        }
        const body = await readJson(req);
        const result = await githubOAuthService.selectRepository({
          userId: session.userId,
          repositoryId: body.repositoryId,
        });
        sendJson(res, 200, result);
        return;
      }
      if (req.method === 'POST' && path === '/api/v1/connectors/github/repositories/revoke') {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        if (!hasGithubAppOrigin(req)) {
          sendJson(res, 403, { error: 'origin_not_allowed', message: 'Repository scope can only be changed from the DarkFinMo app origin.' });
          return;
        }
        if (!githubOAuthService) {
          sendJson(res, 503, { error: 'github_connector_not_configured', message: 'GitHub connection is not configured.' });
          return;
        }
        const body = await readJson(req);
        const revoked = await githubOAuthService.revokeRepositorySelection({
          userId: session.userId,
          repositoryId: body.repositoryId,
        });
        sendJson(res, 200, { revoked });
        return;
      }
      const githubRepositoryMatch = path.match(/^\/api\/v1\/connectors\/github\/repositories\/([1-9][0-9]{0,15})\/(metadata|branches|pulls|checks|content)$/);
      if (req.method === 'GET' && githubRepositoryMatch) {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        const repositoryId = Number(githubRepositoryMatch[1]);
        const view = githubRepositoryMatch[2];
        const reader = await createSelectedGithubReader(session.userId, repositoryId);
        if (view === 'metadata') {
          sendJson(res, 200, await reader.getRepository());
          return;
        }
        if (view === 'branches') {
          const perPage = Number(requestUrl.searchParams.get('perPage') || 30);
          sendJson(res, 200, { branches: await reader.listBranches({ perPage }) });
          return;
        }
        if (view === 'pulls') {
          const state = requestUrl.searchParams.get('state') || 'open';
          const perPage = Number(requestUrl.searchParams.get('perPage') || 30);
          sendJson(res, 200, { pullRequests: await reader.listPullRequests({ state, perPage }) });
          return;
        }
        if (view === 'checks') {
          const ref = requestUrl.searchParams.get('ref') || '';
          const perPage = Number(requestUrl.searchParams.get('perPage') || 50);
          sendJson(res, 200, { checks: await reader.listCheckRuns({ ref, perPage }) });
          return;
        }
        const filePath = requestUrl.searchParams.get('path') || '';
        const ref = requestUrl.searchParams.get('ref') || '';
        sendJson(res, 200, await reader.getFile({ path: filePath, ref }));
        return;
      }
      if (req.method === 'POST' && path === '/api/v1/connectors/render/connect') {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        if (!hasRenderAppOrigin(req)) {
          sendJson(res, 403, { error: 'origin_not_allowed', message: 'Render credentials can only be submitted from the DarkFinMo app origin.' });
          return;
        }
        if (!renderConnectorAvailable || !connectorStore || !connectorVault) {
          sendJson(res, 503, { error: 'render_connector_not_configured', message: 'Render connector storage, vault or account verification is not configured.' });
          return;
        }
        const body = await readJson(req);
        const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : '';
        const apiKey = typeof body.apiKey === 'string' ? body.apiKey : '';
        if (!/^tea-[A-Za-z0-9_-]{3,80}$/.test(workspaceId)
          || apiKey.length < 16 || apiKey.length > 4096 || /[\r\n]/.test(apiKey)) {
          sendJson(res, 400, { error: 'invalid_render_credentials', message: 'A valid Render workspace ID and custom API key are required.' });
          return;
        }
        const readiness = await connectorStore.getConnectorReadiness({ userId: session.userId });
        if (!readiness.ready) {
          sendJson(res, 503, { error: 'connector_storage_not_ready', message: 'Connector storage migrations have not been fully applied.' });
          return;
        }
        // Verify the key against Render before encrypting or storing it.
        await renderRepositoryAdapter.verifyWorkspace({ apiKey, workspaceId });
        const encryptedRecord = connectorVault.seal(apiKey, {
          ownerId: session.userId,
          connectorId: 'render',
          resourceId: workspaceId,
        });
        const existing = await connectorStore.getConnectorLink({ userId: session.userId, connectorId: 'render' });
        await connectorStore.putEncryptedSecret({
          userId: session.userId,
          connectorId: 'render',
          resourceId: workspaceId,
          secretKind: 'render_api_key',
          encryptedRecord,
          expiresAt: null,
        });
        await connectorStore.upsertConnectorLink({
          userId: session.userId,
          connectorId: 'render',
          connectionState: 'connected_read_only',
          providerAccountId: workspaceId,
          providerLabel: workspaceId,
          selectedResources: [],
          permissionSummary: {
            provider: 'Render',
            readOnly: true,
            selectedServicesOnly: true,
            access: ['service metadata', 'deploy history', 'bounded logs'],
          },
        });
        if (existing?.provider_account_id && existing.provider_account_id !== workspaceId) {
          await connectorStore.deleteEncryptedSecret({
            userId: session.userId,
            connectorId: 'render',
            resourceId: existing.provider_account_id,
            secretKind: 'render_api_key',
          });
        }
        await connectorStore.appendAuditEvent({
          userId: session.userId,
          connectorId: 'render',
          eventType: existing ? 'scope_updated' : 'connect_completed',
          actionSummary: existing ? 'Updated encrypted Render workspace credential' : 'Connected a verified Render workspace with read-only access',
          resourceRefs: [{ workspaceId }],
        });
        sendJson(res, 200, {
          state: 'connected_read_only',
          workspaceId,
          selectedServices: [],
          note: 'Render workspace verified. Select individual services before the assistant can inspect them.',
        });
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/connectors/render/services') {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        if (!renderConnectorAvailable || !connectorStore) {
          sendJson(res, 503, { error: 'render_connector_not_configured', message: 'Render connector is not configured.' });
          return;
        }
        const link = await connectorStore.getConnectorLink({ userId: session.userId, connectorId: 'render' });
        if (!link || link.connection_state !== 'connected_read_only') {
          sendJson(res, 404, { error: 'render_not_connected', message: 'Connect a Render workspace first.' });
          return;
        }
        const workspaceId = link.provider_account_id;
        const apiKey = await resolveRenderApiKey(session.userId, workspaceId);
        const result = await renderRepositoryAdapter.listServices({ apiKey, workspaceId });
        await connectorStore.appendAuditEvent({
          userId: session.userId,
          connectorId: 'render',
          eventType: 'accessed',
          actionSummary: 'Listed services in the selected Render workspace',
          resourceRefs: [{ workspaceId }],
        });
        sendJson(res, 200, {
          services: result.services,
          selected: Array.isArray(link.selected_resources) ? link.selected_resources : [],
          truncated: result.truncated === true,
          retrievedAt: result.retrievedAt,
        });
        return;
      }
      if (req.method === 'POST' && path === '/api/v1/connectors/render/services/select') {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        if (!hasRenderAppOrigin(req)) {
          sendJson(res, 403, { error: 'origin_not_allowed', message: 'Render service scope can only be changed from the DarkFinMo app origin.' });
          return;
        }
        if (!renderConnectorAvailable || !connectorStore) {
          sendJson(res, 503, { error: 'render_connector_not_configured', message: 'Render connector is not configured.' });
          return;
        }
        const body = await readJson(req);
        if (!Array.isArray(body.serviceIds) || body.serviceIds.length > 50
          || body.serviceIds.some((id) => typeof id !== 'string' || !/^srv-[A-Za-z0-9_-]{3,80}$/.test(id))) {
          sendJson(res, 400, { error: 'invalid_render_service_scope', message: 'Select up to 50 valid Render service IDs.' });
          return;
        }
        const serviceIds = [...new Set(body.serviceIds)];
        const link = await connectorStore.getConnectorLink({ userId: session.userId, connectorId: 'render' });
        if (!link || link.connection_state !== 'connected_read_only') {
          sendJson(res, 404, { error: 'render_not_connected', message: 'Connect a Render workspace first.' });
          return;
        }
        const workspaceId = link.provider_account_id;
        const apiKey = await resolveRenderApiKey(session.userId, workspaceId);
        const available = await renderRepositoryAdapter.listServices({ apiKey, workspaceId });
        const availableIds = new Set(available.services.map((service) => service.id));
        if (serviceIds.some((id) => !availableIds.has(id))) {
          sendJson(res, 403, { error: 'render_service_not_accessible', message: 'One or more selected services are outside the connected workspace or unavailable.' });
          return;
        }
        await connectorStore.upsertConnectorLink({
          userId: session.userId,
          connectorId: 'render',
          connectionState: 'connected_read_only',
          providerAccountId: workspaceId,
          providerLabel: link.provider_label ?? workspaceId,
          selectedResources: serviceIds,
          permissionSummary: {
            provider: 'Render',
            readOnly: true,
            selectedServicesOnly: true,
            selectedServiceCount: serviceIds.length,
            access: ['service metadata', 'deploy history', 'bounded logs'],
          },
        });
        await connectorStore.appendAuditEvent({
          userId: session.userId,
          connectorId: 'render',
          eventType: 'scope_updated',
          actionSummary: 'Updated selected Render services for read-only assistant access',
          resourceRefs: [{ workspaceId, serviceIds }],
        });
        sendJson(res, 200, { selected: serviceIds });
        return;
      }
      if (req.method === 'POST' && path === '/api/v1/connectors/render/disconnect') {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        if (!hasRenderAppOrigin(req)) {
          sendJson(res, 403, { error: 'origin_not_allowed', message: 'Render can only be disconnected from the DarkFinMo app origin.' });
          return;
        }
        if (!connectorStore) {
          sendJson(res, 503, { error: 'render_connector_not_configured', message: 'Render connector storage is not configured.' });
          return;
        }
        const link = await connectorStore.getConnectorLink({ userId: session.userId, connectorId: 'render' });
        if (!link) {
          sendJson(res, 200, { disconnected: false });
          return;
        }
        if (typeof link.provider_account_id === 'string' && /^tea-[A-Za-z0-9_-]{3,80}$/.test(link.provider_account_id)) {
          await connectorStore.deleteEncryptedSecret({
            userId: session.userId,
            connectorId: 'render',
            resourceId: link.provider_account_id,
            secretKind: 'render_api_key',
          });
        }
        await connectorStore.upsertConnectorLink({
          userId: session.userId,
          connectorId: 'render',
          connectionState: 'revoked',
          providerAccountId: link.provider_account_id ?? null,
          providerLabel: link.provider_label ?? null,
          selectedResources: [],
          permissionSummary: { readOnly: true, disconnected: true },
        });
        await connectorStore.appendAuditEvent({
          userId: session.userId,
          connectorId: 'render',
          eventType: 'disconnected',
          actionSummary: 'Disconnected Render and deleted the encrypted workspace credential',
          resourceRefs: [],
        });
        sendJson(res, 200, { disconnected: true });
        return;
      }
      const renderServiceMatch = path.match(/^\/api\/v1\/connectors\/render\/services\/(srv-[A-Za-z0-9_-]{3,80})\/(metadata|deploys|logs)$/);
      if (req.method === 'GET' && renderServiceMatch) {
        const session = await authenticateConnectorRequest(req, res);
        if (!session) return;
        const serviceId = renderServiceMatch[1];
        const view = renderServiceMatch[2];
        const context = await createSelectedRenderContext(session.userId, serviceId);
        let result;
        if (view === 'metadata') {
          result = await renderRepositoryAdapter.getService({
            apiKey: context.apiKey,
            workspaceId: context.workspaceId,
            serviceId,
          });
        } else if (view === 'deploys') {
          result = await renderRepositoryAdapter.listDeploys({
            apiKey: context.apiKey,
            workspaceId: context.workspaceId,
            serviceId,
            limit: Number(requestUrl.searchParams.get('limit') || 20),
          });
        } else {
          result = await renderRepositoryAdapter.listLogs({
            apiKey: context.apiKey,
            workspaceId: context.workspaceId,
            serviceId,
            startTime: requestUrl.searchParams.get('startTime') || undefined,
            endTime: requestUrl.searchParams.get('endTime') || undefined,
            limit: Number(requestUrl.searchParams.get('limit') || 50),
          });
        }
        await connectorStore.appendAuditEvent({
          userId: session.userId,
          connectorId: 'render',
          eventType: 'accessed',
          actionSummary: 'Read selected Render service ' + view,
          resourceRefs: [{ workspaceId: context.workspaceId, serviceId }],
        });
        sendJson(res, 200, result);
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/instruments') {
        const items = listInstrumentMaster({
          query: requestUrl.searchParams.get('q') || '',
          market: requestUrl.searchParams.get('market') || '',
          exchange: requestUrl.searchParams.get('exchange') || requestUrl.searchParams.get('exchangeId') || '',
          assetClass: requestUrl.searchParams.get('assetClass') || ''
        });
        sendJson(res, 200, {
          schemaVersion: 1,
          items,
          count: items.length,
          source: 'darkfinmo-curated-reference-catalog',
          catalogStatus: 'reference_only_unverified',
          metadataVerificationRequired: true,
          pricesIncluded: false,
          marketDataConnected: false
        });
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/exchanges') {
        const items = listExchangeMaster();
        const calendarCoverage = listExchangeCalendarCoverage();
        sendJson(res, 200, {
          schemaVersion: EXCHANGE_MASTER_SCHEMA_VERSION,
          items,
          count: items.length,
          calendarCoverage,
          calendarCoverageStatus: 'partial_by_venue_and_year',
          holidayCalendarsConfigured: calendarCoverage.length > 0,
          specialSessionCoverageStatus: 'published_announcements_only_where_times_are_verified',
          specialSessionsFullyConfigured: false,
          pricesIncluded: false,
          limitations: MARKET_CALENDAR_LIMITATIONS
        });
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/exchanges/calendar') {
        const exchange = requestUrl.searchParams.get('exchange') || requestUrl.searchParams.get('exchangeId') || '';
        const date = requestUrl.searchParams.get('date') || '';
        if (!exchange || !date) {
          const error = new Error('exchange and date query parameters are required.');
          error.statusCode = 400;
          throw error;
        }
        sendJson(res, 200, getExchangeCalendarContext(exchange, date));
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/exchange-segments') {
        const items = listMarketSegmentCalendarCoverage();
        sendJson(res, 200, {
          schemaVersion: 1,
          items,
          count: items.length,
          calendarCoverageStatus: 'partial_by_segment_and_year',
          liveMarketConnected: false,
          pricesIncluded: false
        });
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/exchange-segments/calendar') {
        const segment = requestUrl.searchParams.get('segment') || '';
        const date = requestUrl.searchParams.get('date') || '';
        const commodityCategory = requestUrl.searchParams.get('commodityCategory') || null;
        if (!segment || !date) {
          const error = new Error('segment and date query parameters are required.');
          error.statusCode = 400;
          throw error;
        }
        sendJson(res, 200, {
          ...getMarketSegmentCalendarContext(segment, date, commodityCategory),
          liveMarketConnected: false
        });
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/exchanges/session') {
        const exchange = requestUrl.searchParams.get('exchange') || requestUrl.searchParams.get('exchangeId') || '';
        const timestamp = requestUrl.searchParams.get('timestamp') || '';
        if (!exchange || !timestamp) {
          const error = new Error('exchange and timestamp query parameters are required.');
          error.statusCode = 400;
          throw error;
        }
        const context = getRegularSessionContext(exchange, timestamp);
        const decision = context.status === 'official_exchange_holiday'
          ? 'scheduled_closed_by_published_exchange_calendar'
          : context.status === 'special_session_schedule_unavailable'
            ? 'special_session_announced_but_hours_unavailable'
            : context.holidayCalendarStatus === 'published_official_schedule' && context.scheduledTradingDay === true && context.withinRegularSessionWindow
              ? 'scheduled_session_window_match_not_market_open_confirmation'
              : 'schedule_window_only_not_market_open_confirmation';
        sendJson(res, 200, {
          ...context,
          liveMarketConnected: false,
          decision
        });
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/market/sources') {
        const registry = marketData.getMarketDataSources();
        const equitySources = equityData.getSources();
        const equityStatus = equityData.getStatus();
        const configured = equityStatus.configured;
        const equityDisplayEnabled = equityStatus.displayEnabled === true;
        sendJson(res, 200, {
          ...registry,
          coverage: { ...(registry.coverage || {}), equities: !configured ? 'historical_daily_api_key_required' : !equityDisplayEnabled ? 'historical_daily_blocked_pending_permission' : 'historical_daily_configured' },
          sources: [...(Array.isArray(registry.sources) ? registry.sources : []), equitySources.provider],
          limitations: [...(Array.isArray(registry.limitations) ? registry.limitations : []), equityDisplayEnabled ? 'Equity data is end-of-day only; realtime quotes and forecasts remain disabled.' : 'Equity public display is blocked until the Alpha Vantage application-use rights are confirmed and explicitly configured.'],
          equityHistory: equitySources
        });
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/recovery/source.tar.gz') {
        if (!sourceBackupToken || sourceBackupToken.length < 32) {
          sendJson(res, 503, { error: 'source_backup_not_configured', message: 'Source recovery download is not configured.' });
          return;
        }
        const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
        const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
        const expectedBuffer = Buffer.from(sourceBackupToken, 'utf8');
        const suppliedBuffer = Buffer.from(supplied, 'utf8');
        const authorized = suppliedBuffer.length === expectedBuffer.length && timingSafeEqual(suppliedBuffer, expectedBuffer);
        if (!authorized) {
          sendJson(res, 401, { error: 'source_backup_unauthorized', message: 'A valid source recovery token is required.' });
          return;
        }
        // The legacy mixed repo stores the app under darkfinmo-web/; the isolated repo stores it at root.
        // Archive only application source files; omit Git metadata, dependencies, and environment files.
        const legacyAppLayout = basename(HERE) === 'darkfinmo-web';
        const archive = spawn('tar', [
          '--exclude=.git', '--exclude=node_modules', '--exclude=.env', '--exclude=.env.*',
          '-czf', '-', '-C', legacyAppLayout ? dirname(HERE) : HERE,
          legacyAppLayout ? 'darkfinmo-web' : '.'
        ], { stdio: ['ignore', 'pipe', 'ignore'] });
        archive.once('error', () => {
          if (!res.headersSent) sendJson(res, 500, { error: 'source_backup_failed', message: 'Could not create the source archive.' });
          else res.destroy();
        });
        archive.once('close', (code) => {
          if (code !== 0 && !res.destroyed) {
            if (!res.headersSent) sendJson(res, 500, { error: 'source_backup_failed', message: 'Could not create the source archive.' });
            else res.destroy();
          }
        });
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'application/gzip',
          'Content-Disposition': 'attachment; filename="darkfinmo-source-backup.tar.gz"',
          'X-Content-Type-Options': 'nosniff'
        });
        archive.stdout.pipe(res);
        req.once('aborted', () => archive.kill('SIGTERM'));
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/intelligence/search/status') {
        sendJson(res, 200, stockIntelligence.status());
        return;
      }
      if ((req.method === 'GET' || req.method === 'POST') && path === '/api/v1/intelligence/search') {
        const body = req.method === 'POST' ? await readJson(req) : null;
        const query = req.method === 'POST'
          ? (typeof body.query === 'string' ? body.query : '')
          : requestUrl.searchParams.get('q') || '';
        const timeRange = req.method === 'POST'
          ? (typeof body.timeRange === 'string' ? body.timeRange : '')
          : requestUrl.searchParams.get('time_range') || '';
        const exchange = req.method === 'POST'
          ? (typeof body.exchange === 'string' ? body.exchange : '')
          : requestUrl.searchParams.get('exchange') || '';
        try {
          assertEntityCoreExternalResearchQuerySafe(query);
          sendJson(res, 200, await stockIntelligence.research(query, { timeRange, exchange }));
        } catch (error) {
          const known = new Set(['invalid_query', 'invalid_time_range', 'invalid_exchange', 'external_research_query_privacy_blocked']);
          if (error && known.has(error.code)) {
            sendJson(res, Number(error.statusCode) || 400, {
              error: error.code,
              message: String(error.message || 'The financial research query is invalid.').slice(0, 220),
              forecastGenerated: false,
            });
            return;
          }
          throw error;
        }
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/research/world-bank/status') {
        sendJson(res, 200, worldBankData.status());
        return;
      }
      if ((req.method === 'GET' || req.method === 'POST') && path === '/api/v1/research/world-bank') {
        const body = req.method === 'POST' ? await readJson(req) : null;
        const query = req.method === 'POST'
          ? (typeof body.query === 'string' ? body.query : '')
          : requestUrl.searchParams.get('q') || '';
        try {
          assertEntityCoreExternalResearchQuerySafe(query);
          sendJson(res, 200, await worldBankData.research(query));
        } catch (error) {
          const known = new Set([
            'invalid_query', 'external_research_query_privacy_blocked', 'provider_unavailable', 'provider_timeout',
            'provider_invalid_response', 'provider_response_too_large', 'unsafe_provider_redirect',
          ]);
          if (error && known.has(error.code)) {
            sendJson(res, Number(error.statusCode) || 503, {
              error: error.code,
              message: String(error.message || 'The World Bank data adapter is unavailable.').slice(0, 220),
              apiKeyRequired: false,
              paidProviderRequired: false,
            });
            return;
          }
          throw error;
        }
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/research/search/status') {
        sendJson(res, 200, webSearch.status());
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/research/search') {
        sendJson(res, 405, {
          error: 'post_required',
          message: 'Public search queries must be sent in a POST JSON body, not a URL query parameter.'
        }, { Allow: 'POST' });
        return;
      }
      if (req.method === 'POST' && path === '/api/v1/research/search') {
        const body = await readJson(req);
        const query = typeof body.query === 'string' ? body.query : '';
        const timeRange = typeof body.timeRange === 'string' ? body.timeRange : '';
        const searchController = new AbortController();
        const requestStartedAt = Date.now();
        const requestId = randomBytes(8).toString('hex');
        let outcome = 'internal_error';
        let responseStatus = 500;
        let result = null;
        const abortSearchIfDisconnected = () => {
          if (!res.writableEnded && !searchController.signal.aborted) {
            searchController.abort(new Error('Public search client disconnected.'));
          }
        };
        req.once('aborted', abortSearchIfDisconnected);
        res.once('close', abortSearchIfDisconnected);
        req.socket.once('close', abortSearchIfDisconnected);
        if (req.aborted || res.destroyed || req.socket.destroyed) abortSearchIfDisconnected();
        try {
          assertEntityCoreExternalResearchQuerySafe(query);
          result = await webSearch.search(query, { timeRange, signal: searchController.signal });
          if (!searchController.signal.aborted && !res.destroyed && !res.writableEnded) {
            responseStatus = 200;
            outcome = 'success';
            sendJson(res, responseStatus, result);
          } else {
            outcome = 'client_disconnected';
            responseStatus = null;
          }
        } catch (error) {
          if (searchController.signal.aborted) {
            outcome = 'client_disconnected';
            responseStatus = null;
            return;
          }
          const known = new Set(['invalid_query', 'external_research_query_privacy_blocked', 'invalid_time_range', 'search_rate_limited', 'search_busy', 'search_unavailable', 'search_node_unavailable', 'search_node_no_results']);
          if (error && known.has(error.code)) {
            responseStatus = Number(error.statusCode) || 503;
            outcome = error.code;
            sendJson(res, responseStatus, {
              error: error.code,
              message: String(error.message || 'Free web search is unavailable.').slice(0, 220),
              apiKeyRequired: false,
              fallbackAvailable: error.code !== "external_research_query_privacy_blocked"
            });
            return;
          }
          throw error;
        } finally {
          req.removeListener('aborted', abortSearchIfDisconnected);
          res.removeListener('close', abortSearchIfDisconnected);
          req.socket.removeListener('close', abortSearchIfDisconnected);
          const resultCount = Array.isArray(result?.results) ? result.results.length : null;
          emitPublicSearchTelemetry({
            event: 'public_search_request',
            requestId,
            occurredAt: new Date().toISOString(),
            method: req.method,
            route: '/api/v1/research/search',
            outcome,
            responseStatus,
            durationMs: Math.max(0, Date.now() - requestStartedAt),
            provider: typeof result?.provider === 'string' ? result.provider.slice(0, 80) : null,
            resultCount: Number.isSafeInteger(resultCount) ? resultCount : null,
            searchSourceCount: Number.isSafeInteger(result?.searchSourceCount) ? result.searchSourceCount : null,
            searchAttemptCount: Number.isSafeInteger(result?.searchAttemptCount) ? result.searchAttemptCount : null,
            withheldLowRelevanceCount: Number.isSafeInteger(result?.withheldLowRelevanceCount)
              ? result.withheldLowRelevanceCount : null,
            sourceOutcomes: Array.isArray(result?.searchSources)
              ? result.searchSources.slice(0, 6).flatMap((source) => {
                if (!source || typeof source !== 'object' || Array.isArray(source)
                  || typeof source.id !== 'string'
                  || !/^[a-z][a-z0-9-]{1,79}$/.test(source.id)
                  || !['ok', 'no_results', 'unavailable'].includes(source.status)
                  || !Number.isSafeInteger(source.resultCount)
                  || source.resultCount < 0 || source.resultCount > 20) return [];
                return [{ id: source.id, status: source.status, resultCount: source.resultCount }];
              })
              : null,
            cacheHit: result?.cache?.hit === true,
          });
        }
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/research/social/status') {
        sendJson(res, 200, socialResearch.status());
        return;
      }
      if ((req.method === 'GET' || req.method === 'POST') && path === '/api/v1/research/social/search') {
        const body = req.method === 'POST' ? await readJson(req) : null;
        const query = req.method === 'POST'
          ? (typeof body.query === 'string' ? body.query : '')
          : requestUrl.searchParams.get('q') || '';
        const hashtags = req.method === 'POST'
          ? (typeof body.hashtags === 'string' ? body.hashtags : '')
          : requestUrl.searchParams.get('hashtags') || '';
        const limit = req.method === 'POST'
          ? (typeof body.limit === 'string' ? body.limit : undefined)
          : requestUrl.searchParams.get('limit') || undefined;
        try {
          assertEntityCoreExternalResearchQuerySafe(query);
          assertEntityCoreExternalResearchHashtagsSafe(hashtags);
          sendJson(res, 200, await socialResearch.search(query, { hashtags, limit }));
        } catch (error) {
          const known = new Set(['invalid_query', 'external_research_query_privacy_blocked', 'invalid_hashtags', 'invalid_result_limit', 'social_rate_limited']);
          if (error && known.has(error.code)) {
            sendJson(res, Number(error.statusCode) || 400, {
              error: error.code,
              message: String(error.message || 'Social research query is invalid.').slice(0, 220),
              apiKeyRequired: false,
              paidProviderRequired: false
            });
            return;
          }
          throw error;
        }
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/research/page/status') {
        sendJson(res, 200, researchPage.status());
        return;
      }
      if (req.method === 'POST' && path === '/api/v1/research/page') {
        const body = await readJson(req);
        const pageController = new AbortController();
        const abortPageIfDisconnected = () => {
          if (!res.writableEnded && !pageController.signal.aborted) {
            pageController.abort(new Error('Public page-recovery client disconnected.'));
          }
        };
        req.once('aborted', abortPageIfDisconnected);
        res.once('close', abortPageIfDisconnected);
        req.socket.once('close', abortPageIfDisconnected);
        if (req.aborted || res.destroyed || req.socket.destroyed) abortPageIfDisconnected();
        try {
          const page = await researchPage.retrieve(body.url, { signal: pageController.signal });
          if (!pageController.signal.aborted && !res.destroyed && !res.writableEnded) {
            sendJson(res, 200, page);
          }
        } catch (error) {
          if (pageController.signal.aborted) return;
          const known = new Set([
            'invalid_page_url', 'unsafe_page_url', 'unsafe_page_destination', 'page_host_unavailable',
            'page_fetch_failed', 'page_timeout', 'page_too_large', 'page_rate_limited',
            'page_redirect_loop', 'page_redirect_limit', 'page_redirect_invalid',
            'unsupported_page_type', 'page_text_unavailable'
          ]);
          if (error && known.has(error.code)) {
            sendJson(res, Number(error.statusCode) || 503, {
              error: error.code,
              message: String(error.message || 'The public page could not be imported.').slice(0, 240),
              apiKeyRequired: false,
              paidProviderRequired: false
            });
            return;
          }
          throw error;
        } finally {
          req.removeListener('aborted', abortPageIfDisconnected);
          res.removeListener('close', abortPageIfDisconnected);
          req.socket.removeListener('close', abortPageIfDisconnected);
        }
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/research/scholarly/status') {
        sendJson(res, 200, scholarlyResearch.status());
        return;
      }
      if ((req.method === 'GET' || req.method === 'POST') && path === '/api/v1/research/scholarly') {
        const body = req.method === 'POST' ? await readJson(req) : null;
        const query = req.method === 'POST'
          ? (typeof body.query === 'string' ? body.query : '')
          : requestUrl.searchParams.get('q') || '';
        const rows = req.method === 'POST'
          ? (typeof body.rows === 'string' ? body.rows : undefined)
          : requestUrl.searchParams.get('rows') || undefined;
        try {
          assertEntityCoreExternalResearchQuerySafe(query);
          sendJson(res, 200, await scholarlyResearch.search(query, { rows }));
        } catch (error) {
          const known = new Set([
            'invalid_query', 'external_research_query_privacy_blocked', 'invalid_result_limit', 'research_busy',
            'research_rate_limited', 'research_provider_rate_limited',
            'research_provider_timeout', 'research_provider_unavailable',
            'research_provider_invalid_response'
          ]);
          if (error && known.has(error.code)) {
            sendJson(res, Number(error.statusCode) || 503, {
              error: error.code,
              message: String(error.message || 'Scholarly search is unavailable.').slice(0, 220),
              provider: 'Crossref',
              apiKeyRequired: false,
              fallbackAvailable: error.code !== "external_research_query_privacy_blocked"
            });
            return;
          }
          throw error;
        }
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/equities/sources') {
        sendJson(res, 200, equityData.getSources());
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/equities/daily') {
        const symbol = requestUrl.searchParams.get('symbol') || '';
        try {
          const result = await equityData.getDailySeries(symbol);
          sendJson(res, 200, result);
        } catch (error) {
          const known = new Set(['invalid_symbol', 'api_key_required', 'market_data_rights_unverified', 'daily_request_limit', 'rate_limited', 'invalid_upstream_payload', 'invalid_upstream_timestamp', 'invalid_upstream_json', 'provider_message', 'invalid_upstream_price', 'timeout', 'network_error', 'upstream_http_error', 'future_daily_bar']);
          if (error && known.has(error.code)) {
            sendJson(res, Number(error.statusCode) || 502, {
              error: error.code,
              message: String(error.message || 'Equity daily history unavailable.').slice(0, 220),
              provider: 'Alpha Vantage',
              forecastGenerated: false
            });
            return;
          }
          throw error;
        }
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/market/history-sources') {
        sendJson(res, 200, marketHistory.getSources());
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/market/history-summary') {
        const symbol = requestUrl.searchParams.get('symbol') || '';
        try {
          sendJson(res, 200, await marketHistory.getSummary(symbol));
        } catch (error) {
          const known = new Set(['invalid_symbol', 'unsupported_symbol', 'provider_disabled', 'provider_timeout', 'provider_unavailable', 'provider_rate_limited', 'local_request_interval', 'local_request_limit', 'invalid_upstream_json', 'invalid_upstream_payload', 'insufficient_history', 'future_upstream_timestamp', 'upstream_payload_too_large']);
          if (error && known.has(error.code)) {
            sendJson(res, Number(error.statusCode) || 503, {
              error: error.code,
              message: String(error.message || 'Free historical summary is unavailable.').slice(0, 220),
              provider: 'GetMarketHistory',
              dataMode: 'historical_daily_derived_summary',
              rawSeriesIncluded: false,
              rawBarsReturnedToClient: false,
              forecastGenerated: false,
              fallbackAvailable: true
            });
            return;
          }
          throw error;
        }
        return;
      }
      if (req.method === 'GET' && path === '/api/v1/market/quote') {
        const symbol = requestUrl.searchParams.get('symbol') || '';
        try {
          const quote = await marketData.getCryptoQuote(symbol);
          sendJson(res, quote.status === 'unavailable' ? 503 : 200, quote);
        } catch (error) {
          if (error && error.statusCode === 400) {
            sendJson(res, 400, { error: error.code || 'invalid_symbol', message: error.message });
            return;
          }
          if (error && error.statusCode === 503 && error.code === 'market_data_rights_unverified') {
            sendJson(res, 503, { error: error.code, message: error.message, displayEnabled: false, forecastGenerated: false });
            return;
          }
          throw error;
        }
        return;
      }
      if (req.method === 'POST' && path === '/api/v1/analysis/series') {
        const body = await readJson(req);
        try {
          sendJson(res, 200, analyzeCloseSeries(body));
        } catch (error) {
          if (error && error.statusCode === 400) {
            sendJson(res, 400, { error: error.code || 'invalid_series', message: error.message });
            return;
          }
          throw error;
        }
        return;
      }
      if (req.method === 'POST' && path === '/api/v1/analysis') {
        const body = await readJson(req);
        if (typeof body.symbol !== 'string' || body.symbol.trim().length < 1 || body.symbol.trim().length > 32) {
          sendJson(res, 400, { error: 'invalid_symbol', message: 'Provide an instrument symbol between 1 and 32 characters.' });
          return;
        }
        if (body.horizon !== undefined && (
          typeof body.horizon !== 'string' ||
          !['Intraday', '5 trading days', '1 month', '3 months'].includes(body.horizon)
        )) {
          sendJson(res, 400, { error: 'invalid_horizon', message: 'Select a supported forecast horizon.' });
          return;
        }
        unavailable(res, 'financial_analysis', 'Market-data and forecast adapters are not configured. No price or forecast was generated.');
        return;
      }
      if ((req.method === 'GET' || req.method === 'POST') && path.startsWith('/api/v1/forecasts')) {
        unavailable(res, 'forecast_journal', 'A durable, user-scoped database and authentication are required before forecasts can be stored or read.');
        return;
      }
      if (path.startsWith('/api/')) {
        sendJson(res, 404, { error: 'not_found', message: 'Unknown API route.' });
        return;
      }
      sendJson(res, 404, { error: 'not_found', message: 'Route not found.' });
    } catch (error) {
      if (res.headersSent) { res.destroy(); return; }
      const status = Number(error && error.statusCode) || 500;
      sendJson(res, status, {
        error: status === 413 ? 'payload_too_large' : status === 400 ? 'invalid_request' : 'internal_error',
        message: status < 500 ? error.message : 'The request could not be completed.'
      });
    }
  });
  if (ownsConnectorPool && connectorPool) {
    server.on('close', () => { void connectorPool.end().catch(() => {}); });
  }
  return server;
}
const invokedPath = process.argv[1] ? fileURLToPath(import.meta.url) === process.argv[1] : false;
if (invokedPath) {
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    process.stderr.write('PORT must be an integer between 1 and 65535.\n');
    process.exitCode = 1;
  } else {
    const server = createDarkFinmoServer();
    server.listen(port, '0.0.0.0', () => {
      process.stdout.write('DarkFinMo research web/API listening on port ' + port + '; quotes, validated forecasts and broker execution remain capability-gated.\n');
    });
  }
}
