import { parseCloseSeriesCsv } from './csv-series.mjs';
import { buildCloseChartGeometry } from './csv-chart.mjs';
import { createMarketRecord } from './market-record.mjs';

const byId = (id) => document.getElementById(id);
const form = byId('csvImportForm');
if (form) {
  const fileInput = byId('csvFile'), symbolInput = byId('csvSymbol');
  const previewButton = byId('previewCsv'), analyzeButton = byId('analyzeCsv');
  const status = byId('csvImportStatus'), preview = byId('csvPreview'), result = byId('csvResult');
  let parsed = null, importedName = '';
  function message(text, type = '') { status.textContent = text; status.className = 'tiny csv-status' + (type ? ' ' + type : ''); }
  function clearAnalysis() { parsed = null; importedName = ''; analyzeButton.disabled = true; preview.replaceChildren(); result.replaceChildren(); }
  function el(tag, text, cls) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (cls) node.className = cls; return node; }
  function fmt(value) { return Number(value).toLocaleString(undefined, { maximumFractionDigits: 6 }); }

  function renderCloseChart(points, symbol) {
    const geometry = buildCloseChartGeometry(points);
    const figure = el('figure', undefined, 'csv-chart-figure');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 ' + geometry.width + ' ' + geometry.height);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-labelledby', 'csvChartTitle csvChartDescription');
    svg.setAttribute('focusable', 'false');

    const svgEl = (tag, attributes, text) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attributes || {})) node.setAttribute(name, String(value));
      if (text !== undefined) node.textContent = text;
      return node;
    };
    svg.append(
      svgEl('title', { id: 'csvChartTitle' }, symbol + ' historical close-price chart'),
      svgEl('desc', { id: 'csvChartDescription' },
        'Line chart of ' + points.length + ' user-supplied close-price observations from ' +
        points[0].timestamp + ' through ' + points[points.length - 1].timestamp +
        '. The data source has not been independently verified. The chart contains no forecast.')
    );

    for (const tick of geometry.ticks) {
      svg.append(
        svgEl('line', {
          x1: geometry.plot.left, y1: tick.y,
          x2: geometry.plot.left + geometry.plot.width, y2: tick.y,
          stroke: 'var(--line)', 'stroke-width': 1, 'stroke-dasharray': '3 5'
        }),
        svgEl('text', {
          x: geometry.plot.left - 9, y: tick.y + 4,
          fill: 'var(--muted)', 'font-size': 11, 'text-anchor': 'end'
        }, fmt(tick.value))
      );
    }

    svg.append(svgEl('polyline', {
      points: geometry.points.map((point) => point.x.toFixed(2) + ',' + point.y.toFixed(2)).join(' '),
      fill: 'none', stroke: 'var(--mint)', 'stroke-width': 2.8,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      'vector-effect': 'non-scaling-stroke'
    }));
    const last = geometry.points[geometry.points.length - 1];
    svg.append(svgEl('circle', {
      cx: last.x, cy: last.y, r: 4.2,
      fill: 'var(--mint)', stroke: 'var(--panel)', 'stroke-width': 2
    }));
    for (const item of geometry.dateLabels) {
      svg.append(svgEl('text', {
        x: item.x, y: geometry.height - 10,
        fill: 'var(--muted)', 'font-size': 11,
        'text-anchor': item.x === geometry.plot.left ? 'start' :
          item.x === geometry.plot.left + geometry.plot.width ? 'end' : 'middle'
      }, item.label));
    }

    const heading = el('div', symbol + ' · Historical close price', 'csv-chart-title');
    const caption = el('figcaption',
      'Observed closes only · ' + points.length + ' rows · ' +
      fmt(geometry.observedMin) + '–' + fmt(geometry.observedMax) +
      ' range · no projected or future values', 'csv-chart-caption tiny muted');
    figure.append(heading, svg, caption);
    return figure;
  }

  fileInput.addEventListener('change', () => { clearAnalysis(); message(fileInput.files[0] ? 'File selected. Preview it before analysis.' : 'Choose a CSV file.'); });
  symbolInput.addEventListener('input', () => { if (parsed) { clearAnalysis(); message('Symbol changed. Preview the file again to confirm the analysis symbol.'); } });
  previewButton.addEventListener('click', async () => {
    clearAnalysis();
    const file = fileInput.files && fileInput.files[0];
    if (!file) { message('Choose a .csv file first.', 'error'); return; }
    if (!file.name.toLowerCase().endsWith('.csv')) { message('Only files with a .csv extension are accepted.', 'error'); return; }
    if (file.size > 16 * 1024) { message('The selected file exceeds the 16 KiB limit.', 'error'); return; }
    if (file.size === 0) { message('The selected file is empty.', 'error'); return; }
    previewButton.disabled = true; message('Reading and validating the file locally…');
    try {
      const parsedCsv = parseCloseSeriesCsv(await file.text(), symbolInput.value);
      importedName = file.name.slice(0, 100);
      const importedAt = new Date().toISOString();
      parsed = {
        ...parsedCsv,
        provenance: createMarketRecord({
          symbol: parsedCsv.symbol, assetClass: "unknown", exchange: null, currency: null, interval: "unknown",
          providerId: "user-supplied-csv", providerName: "User-supplied CSV",
          sourceTime: parsedCsv.points.at(-1).timestamp, sourceTimeType: "observation_timestamp_range_end",
          observedFrom: parsedCsv.points[0].timestamp, observedThrough: parsedCsv.points.at(-1).timestamp,
          retrievedAt: null, receivedAt: importedAt, checkedAt: importedAt,
          freshnessStatus: "unverified", ageSeconds: null, ageDays: null,
          cacheHit: false, cacheAgeSeconds: 0, cacheTtlSeconds: 0,
          rightsStatus: "user_supplied_rights_unverified", sourceVerified: false,
          qualityFlags: ["source_not_independently_verified", "currency_not_declared", "interval_not_declared"]
        })
      };
      preview.append(el('div', importedName + ' · ' + parsed.points.length + ' observations · source not independently verified · received in browser (UTC): ' + parsed.provenance.timestamps.receivedAt, 'tiny muted'));
      const table = el('table'), head = el('thead'), headerRow = el('tr');
      ['Timestamp (UTC normalized)', 'Close (as supplied)'].forEach((name) => headerRow.append(el('th', name)));
      head.append(headerRow); const body = el('tbody');
      parsed.points.slice(0, 5).forEach((point) => { const row = el('tr'); row.append(el('td', point.timestamp), el('td', fmt(point.close))); body.append(row); });
      table.append(head, body); preview.append(table);
      if (parsed.points.length > 5) preview.append(el('div', 'Showing 5 of ' + parsed.points.length + ' observations. All rows were validated locally.', 'tiny muted'));
      analyzeButton.disabled = false;
      message('CSV validated. Nothing has been uploaded yet. Review the preview, then run descriptive analysis.', 'success');
    } catch (error) { clearAnalysis(); message(error && error.message ? error.message : 'CSV could not be parsed.', 'error'); }
    finally { previewButton.disabled = false; }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!parsed) { message('Preview and validate the CSV before analysis.', 'error'); return; }
    analyzeButton.disabled = true; previewButton.disabled = true; message('Sending validated price observations to the analysis API…'); result.replaceChildren();
    try {
      const response = await fetch('/api/v1/analysis/series', {
        method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(parsed)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'The API rejected this series.');
      result.append(el('h3', data.symbol + ' · Historical descriptive statistics'));
      result.append(el('p', 'Source: ' + importedName + ' (user supplied, not verified). Last observation: ' + data.lastTimestamp + '.'));
      const grid = el('div', undefined, 'csv-metrics');
      [
        ['Observations', data.observations], ['Total return', fmt(data.totalReturnPct) + '%'],
        ['First close', fmt(data.firstClose)], ['Last close', fmt(data.lastClose)],
        ['SMA 5', fmt(data.sma5)], ['SMA 20', fmt(data.sma20)],
        ['Volatility per bar', fmt(data.volatilityPctPerBar) + '%'], ['Maximum drawdown', fmt(data.maxDrawdownPct) + '%'],
        ['Trend vs SMA 20', data.trend.replaceAll('_', ' ')]
      ].forEach(([label, value]) => { const metric = el('div', undefined, 'csv-metric'); metric.append(el('span', String(label), 'muted tiny'), el('strong', String(value))); grid.append(metric); });
      result.append(grid);
      result.append(renderCloseChart(parsed.points, data.symbol));
      result.append(el('div', 'Provenance schema v' + parsed.provenance.schemaVersion + ' · provider retrieval: not applicable to a local file · currency, interval, and external source rights remain unverified.', 'tiny muted'));
      result.append(el('div', 'No forecast, buy/sell signal, probability, target, or expected profit was generated. These are historical statistics based solely on the imported data.', 'notice'));
      result.append(el('div', data.limitations.join(' '), 'tiny muted'));
      message('Analysis completed. The file was not stored; source accuracy remains unverified.', 'success');
    } catch (error) { message(error && error.message ? error.message : 'Analysis could not be completed.', 'error'); }
    finally { analyzeButton.disabled = !parsed; previewButton.disabled = false; }
  });
  byId('downloadCsvTemplate')?.addEventListener('click', () => {
    const template = 'timestamp,close\n' + Array.from({ length: 20 }, (_, i) => new Date(Date.UTC(2026, 0, i + 1)).toISOString() + ',' + (100 + i)).join('\n') + '\n';
    const blob = new Blob([template], { type: 'text/csv;charset=utf-8' }), url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = 'darkfinmo-example-series.csv'; link.click(); URL.revokeObjectURL(url);
  });
}
