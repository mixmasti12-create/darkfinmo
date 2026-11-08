# Data Scientist AI — Data Studio v1 implementation plan

Status: implemented on `feat/phase2-data-studio-v1`; automated CI passed, deployed browser acceptance pending.

## 1. Goal

Build the first useful, general-purpose data-science workspace inside DarkFinMo. A user should be able to import a small dataset, understand its structure and quality, run reproducible descriptive analysis, visualize selected columns, and export a report. Finance is one supported example, not the product boundary.

This first slice is deliberately deterministic and local-first. It must not pretend that descriptive statistics are machine-learning predictions or that an LLM has discovered scientific truth.

## 2. Source-code audit (2026-11-08)

The current Phase 1 feature branch already has a Node 22 ESM service, React 19 + TypeScript + Vite, and a dependency-light test setup. Existing data modules include:

- `csv-import.mjs`: current CSV import path tied to close-price series.
- `csv-series.mjs`: strict finance-series CSV parser, currently limited to 16 KiB and 20–200 rows.
- `series-analysis.mjs`: close-series statistics and moving-average analysis, currently limited to 20–200 points.
- `csv-chart.mjs`: chart geometry for the close-series view.
- `market-record.mjs`: validated timestamped market-record schema.
- `server.mjs`: Node HTTP API and static-site service.
- Tests are Node's built-in test runner; `package.json` currently has no general dataframe, plotting, Python, or ML runtime dependency.

These existing finance-specific parsers should remain stable. Do not widen their accepted input silently or change their validation contracts to accommodate generic datasets.

## 3. Research and architecture decisions

### Local-first computation

For the initial dataset size, perform parsing, profiling, descriptive statistics, filtering and chart preparation in the browser. This avoids sending private uploads to a server, avoids paid API dependencies, and works without an AI provider key. Server persistence is explicitly out of scope until the separate authentication and row-level-security release gates are completed.

### Deterministic analysis before generative explanations

The numeric results must be computed by tested code. Optional natural-language explanations may be layered on later, but must cite the computed metrics and must not alter them. If no model provider is configured, all core Data Studio features still work.

### Explicit data limits and safe parsing

Create a new generic tabular-data parser rather than relaxing `csv-series.mjs`. Define and test limits for file bytes, row count, column count, cell length, encoding, quoted fields, delimiters, duplicate headers, empty rows, malformed records, and numeric/date inference. Reject unsupported or oversized files with actionable errors; never silently truncate a dataset.

Initial accepted format: CSV only. XLSX, JSON, Parquet, remote URLs and database connectors are later extensions.

### Reproducibility

Every analysis result should include a dataset fingerprint, analysis schema/version, row/column counts, selected columns, missing-value policy, and UTC creation timestamp. Keep raw uploaded data in memory only for v1. Exported reports must distinguish source values from derived results.

## 4. Data Studio v1 user workflow

1. Open Data Studio from the primary navigation.
2. Upload or drop a CSV; show the filename, size, and detected delimiter/encoding.
3. Preview a bounded number of rows and columns before analysis.
4. Show a schema table with column name, inferred type, non-empty count, missing count, distinct count, and inference confidence.
5. Show a data-quality report: missing cells, duplicate rows, duplicate column names, parse failures, constant columns, and potential outliers. Flag possible issues; do not silently delete or impute records.
6. Let the user choose numeric, categorical, date/time, or text columns for analysis.
7. Provide descriptive statistics: count, missing, mean, median, standard deviation, min/max, quartiles and frequency summaries where applicable. Define sample vs population standard deviation in the UI.
8. Provide pairwise correlation only for selected numeric columns, label Pearson correlation explicitly, and warn that correlation does not establish causation.
9. Provide a chart builder for a selected x column and y column(s), with line, bar, histogram and scatter views where the data types permit them. Charts must have accessible labels and tabular equivalents.
10. Export a self-contained analysis report (CSV summary and JSON metadata first; printable HTML/PDF can follow once a supported export path is tested).

## 5. Proposed module boundaries

Keep pure analysis logic independent from React:

- `tabular-csv.mjs`: generic CSV parsing and normalized table representation.
- `dataset-profile.mjs`: schema inference, quality checks and dataset fingerprint.
- `descriptive-stats.mjs`: tested deterministic summary functions.
- `correlation.mjs`: pairwise Pearson correlation with explicit handling of missing and constant columns.
- `data-chart.mjs`: chart-ready data transforms; rendering stays in UI.
- `data-studio.test.mjs` (or focused test files): adversarial parsing and numerical correctness tests.
- React Data Studio route/components: upload, preview, profile, analysis, chart and export interactions.

Exact filenames may change after the Phase 1 route/component audit, but the separation between parsing, analysis and presentation should remain.

## 6. Numerical and data-quality rules

- Never coerce malformed strings to zero.
- Never discard rows without showing the count and reason.
- Keep missing values distinct from zero and empty strings.
- Parse timestamps only when an unambiguous format or explicit user choice exists; preserve original text alongside normalized UTC values.
- Detect duplicate records without deleting them.
- Report outliers as review flags using a documented method (initially IQR); do not call them errors by default.
- Correlation uses pairwise complete observations, reports the effective sample size, and returns an explicit unavailable state for constant or insufficient columns.
- Use numerically stable algorithms where practical; add tests for empty, singleton, constant, large-magnitude and mixed-sign values.
- All user-facing claims must be traceable to a deterministic calculation and the selected dataset.

## 7. Security, privacy and performance

- Do not upload file contents to external APIs.
- Do not persist user files in Render's ephemeral filesystem or browser localStorage by default.
- Do not log raw rows, file contents, secrets, or personally identifying dataset values.
- Bound memory and CPU work; show progress for larger permitted files and provide cancellation.
- Render table cells as text, never as trusted HTML.
- Keep CSP and file-handling tests intact.
- No external scripts, paid SDKs, API keys, or additional hosting costs are required for v1.

## 8. Acceptance criteria

- A small valid CSV imports, previews, profiles, analyzes, charts and exports successfully on desktop and mobile.
- Empty, malformed, oversized, quoted, Unicode, duplicate-header, missing-value and mixed-type CSV fixtures are covered.
- Statistical outputs match independently hand-calculated fixtures within documented floating-point tolerances.
- Missing values, duplicate rows, outliers and inferred types are visible and never silently rewritten.
- A dataset with private-looking values is processed locally; tests verify no upload/network call is made by the analysis path.
- Keyboard navigation, screen-reader labels, responsive layout and chart table alternatives are tested.
- Existing market-series, market-data, server, build and smoke tests remain green.
- The UI clearly labels this as descriptive analysis, not a predictive model or scientific conclusion.

## 9. Sequencing and release gates

1. Complete Phase 1 React navigation and deployed browser acceptance. PR #2 remains draft until its Chromium/WebKit run finishes and the deployment, mobile layout, accessibility, account fail-closed state, and CSP checks are reviewed.
2. Merge/release Phase 1 only after all acceptance gates pass; keep authentication and persistence disabled until Neon/Auth/RLS are independently provisioned and tested.
3. Implement the generic CSV parser and fixtures.
4. Implement dataset profiling and deterministic statistics with unit tests.
5. Add the Data Studio UI and chart transforms.
6. Add exports, accessibility checks and desktop/mobile end-to-end tests.
7. Open a separate reviewable pull request. Do not deploy automatically to the production website.

## 10. What v1 does not claim

No autonomous scientist, LLM agent, causal discovery, trained predictive model, scientific-paper verification, experiment orchestration, or live external data ingestion is delivered by this slice. Those require separate research, evaluation datasets, baselines, reproducibility controls and review gates. The next scientific milestone after Data Studio is a separate ML Workbench with train/validation/test separation, leakage checks, baseline comparisons, calibration and uncertainty reporting.

## Implementation status — Phase 2 branch

The first implementation slice is in `feat/phase2-data-studio-v1` and is kept separate from the Phase 1 website branch.

Implemented:
- Bounded CSV parser with UTF-8 BOM handling, quoted fields, escaped quotes, CRLF/LF, comma/semicolon/tab delimiter detection, duplicate headers, raw text whitespace preservation, and limits for file size, rows, columns, and cell length.
- Schema inference for numeric, date, boolean, categorical, text, and empty columns.
- Quality profile for missing cells, duplicate rows/headers, constant columns, likely numeric parse failures, and IQR outlier flags.
- Numeric descriptive statistics (mean, median, sample standard deviation, min/max, quartiles) and categorical frequency summaries; blank numeric cells are treated as missing, never silently coerced to zero.
- Pairwise-complete Pearson correlations with sample counts and undefined-result warnings.
- Histogram, category-bar, scatter, and line chart transforms, with accessible chart labels and table alternatives.
- React Data Studio page, local CSV import, preview, quality report, schema, stats, correlations, and summary CSV / metadata JSON export.

Verification:
- Final GitHub Actions runs `42514367017` and `42514372639` passed typecheck, all 122 tests, production build, and built-server/API smoke checks after the missing-value and raw-text integrity fixes.
- The latest line-chart-enhanced and missing-value-safe commit passed the same full CI gate.
- GitHub and GitLab Phase 2 branches were compared by blob SHA for all 18 source/test files; all checked files match exactly.

Privacy and limitations:
- Parsing and analysis execute in the browser. No CSV upload, network call, localStorage, or server persistence is used.
- Raw cell values are not included in exported metadata or application logs.
- The FNV-1a fingerprint is explicitly non-cryptographic.
- This phase does not claim predictive ML, causal discovery, autonomous scientific reasoning, or external scientific literature verification. Those remain later phases.


## Implementation checkpoint — 2026-11-09

The Data Studio v1 source implementation is present on the Phase 2 feature branch.

- Generic CSV parsing is separate from the finance-specific close-series parser. It supports bounded CSV parsing, quoted fields, BOM, CRLF/LF, comma/semicolon/tab delimiters, duplicate headers, strict UTF-8 byte decoding, and explicit size/shape errors.
- Dataset profiling reports inferred types, missing values, duplicate rows/headers, constant columns, numeric parse failures, and IQR outlier flags.
- Deterministic descriptive statistics, pairwise Pearson correlation, and histogram/category/scatter/line chart transforms are implemented. Numeric summaries and correlation use scaled online calculations to reduce overflow risk.
- The React Data Studio route supports local file selection/drop, preview, schema/quality views, statistics, correlations, chart selection, CSV summary export and JSON metadata export.
- Raw CSV data is processed in the browser and is not sent to an API or persisted by the Data Studio flow. Metadata export excludes raw cell values.
- Latest GitHub push and pull-request CI runs passed **125 tests, 0 failures**, TypeScript, production Vite build and built-server smoke checks. The latest CI revision is GitHub commit `b5a16e349d42e72cb66e6e2d20bb868c02344a6d`.
- Seven changed implementation/configuration files were compared across GitHub and GitLab; all seven blob hashes match.
- Automated deployed browser acceptance is still pending. The dedicated free Render validation service must first be switched from the Phase 1 branch to this Phase 2 branch, then the Chromium/WebKit mobile/desktop suite and accessibility scan must pass.
- Authentication, durable persistence, remote upload, predictive ML and autonomous scientific claims remain out of scope for Data Studio v1.

**Release status:** source implementation and CI passed; deployed browser acceptance and release review remain open. Do not merge or deploy the public preview based on source CI alone.
