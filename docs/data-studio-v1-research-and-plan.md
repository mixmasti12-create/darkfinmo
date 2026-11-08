# Data Studio v1 — research and implementation plan

Research date: 2026-11-09

## Research reviewed

The first implementation is deterministic and local-first. Research was performed across 14 targeted searches (70 result slots) and seven primary or authoritative documents were read directly.

- RFC 4180: https://www.rfc-editor.org/rfc/rfc4180.html — quoted delimiters, escaped quotes, embedded line breaks, optional final newline, and equal-width records.
- UK Government Tabular Data Standard: https://www.gov.uk/government/publications/recommended-open-standards-for-government/tabular-data-standard — UTF-8, one header row, CRLF/LF handling, and common CSV interoperability issues.
- MDN File API: https://developer.mozilla.org/en-US/docs/Web/API/File_API/Using_files_from_web_applications — local file selection and file access in web applications and workers.
- OWASP CSV Injection: https://owasp.org/www-community/attacks/CSV_Injection — spreadsheet formula injection from untrusted exported text and the limitations of universal CSV sanitization.
- NIST measures of location: https://itl.nist.gov/div898/handbook/eda/section3/eda351.htm — mean, median, and location summaries.
- NIST measures of scale: https://itl.nist.gov/div898/handbook/eda/section3/eda356.htm — sample standard deviation, IQR, MAD, and tail sensitivity.
- NIST box plots: https://www.itl.nist.gov/div898/handbook/eda/section3/boxplot.htm — quartiles and 1.5-IQR outlier fences.
- W3C WAI complex images: https://www.w3.org/WAI/tutorials/images/complex/ — charts need short and long text alternatives.
- W3C WAI tables: https://www.w3.org/WAI/tutorials/tables/ — header/data relationships and structural table markup.
- Hyndman time-series cross-validation: https://robjhyndman.com/hyndsight/tscv/ — rolling forecasting origin and strictly past-only training.
- Gneiting, Balabdaoui and Raftery (2007): https://academic.oup.com/jrsssb/article/69/2/243/7109375 — probabilistic calibration, sharpness, and proper scoring rules.

## Product boundary

Data Studio v1 is a deterministic data-analysis workspace, not an autonomous scientist or a predictive model. It does not upload files, call an AI API, scrape sources, train a model, infer causality, or save raw datasets. The file remains in browser memory and is cleared on reload or when the user selects Clear.

## Resource and privacy limits

- Maximum file size: 10 MiB.
- Maximum data rows: 50,000.
- Maximum columns: 100.
- Maximum cells: 500,000.
- Parsing and analysis run in a Web Worker; invalid UTF-8 and malformed quoted fields produce explicit errors.
- No raw values in logs, network requests, localStorage, IndexedDB, or server persistence.
- All values are rendered as text; CSV summary export protects formula-leading untrusted text. JSON metadata export excludes raw rows.

## CSV behavior

Support comma, semicolon, tab, and pipe delimiters, with automatic detection and a user override. Support UTF-8 BOM, CRLF/LF/CR records, quoted separators, escaped double quotes, and quoted embedded line breaks. Normalize blank and duplicate headers to unique labels. Preserve extra fields by adding extra columns and pad short records with empty cells; surface warnings rather than silently dropping values. Skip wholly blank lines and report their count.

## Statistical conventions

- Numeric inference uses strict finite decimal/scientific notation; dates are recognized only in ISO-like forms.
- Mean and sample standard deviation use a numerically stable one-pass Welford calculation; sample standard deviation uses n-1 and is unavailable for n below 2.
- Quartiles use the explicitly documented type-7 linear interpolation convention.
- IQR outliers are flagged at 1.5 times IQR; observations are never deleted or winsorized automatically.
- Pearson correlations use pairwise complete observations, report pair count, return undefined for constant columns, and warn on small samples. They are described as linear association only, never causation.

## Charts and accessibility

Provide line, bar, histogram, and scatter plots as responsive SVG. Each chart has a title, a meaningful description, axis labels, visible values, and a matching HTML data table. Do not rely on color alone. Use semantic table captions, header cells, and keyboard-accessible controls.

## Implementation modules

- tabular-csv.js — bounded CSV state-machine parser and delimiter detection.
- dataset-profile.js — type inference, missingness, duplicates, constants, and IQR flags.
- descriptive-stats.js — numeric summaries and categorical frequencies.
- correlation.js — pairwise Pearson correlation with sample-size warnings.
- csv-export.js — quoted CSV output and formula-injection mitigation.
- data-studio.worker.ts — local file decoding and analysis off the main thread.
- data-studio.tsx and data-chart.tsx — UI, exports, and accessible visualizations.
- data-studio.css — responsive styles.
- scripts/data-studio.test.mjs — parser, statistics, correlation, export, and privacy regression tests.

## Acceptance tests

1. Parser: BOM, LF/CRLF, quoted commas, escaped quotes, embedded line breaks, empty fields, duplicate/blank headers, ragged rows, blank lines, malformed quotes, delimiter override, and every resource cap.
2. Profile: numeric/boolean/date/text/mixed columns, missing values, duplicate rows, constant columns, invalid numeric values, and IQR outliers.
3. Statistics: known mean, median, sample SD, min/max, type-7 quartiles, and category frequencies.
4. Correlation: perfect positive/negative relationships, pairwise missingness, constant columns, and small-sample warnings.
5. Export: quoting, embedded quotes, formula-leading labels, and metadata without raw rows.
6. Privacy: processing modules contain no fetch, XHR, browser storage, or beacon calls.
7. Browser: desktop/mobile file selection, drag/drop, analysis results, clear/reset, accessible chart descriptions, WCAG 2.1 AA axe scan, and no POST/network upload caused by importing a file.

## Next stages

ML Workbench comes only after Data Studio is reliable. It will require time-ordered train/test splits, rolling-origin evaluation, strong naive baselines, calibration and proper scoring rules, uncertainty intervals, and reproducible experiment logs. The autonomous Scientist AI comes after that and must cite evidence, preserve hypotheses and experiment lineage, distinguish observation from inference, and never claim causal discovery without an appropriate design.
