# DarkFinmo AI Scientist & Data Intelligence Platform

**Status:** product expansion requested on 2026-11-08; research and architecture plan drafted.  
**Product:** DarkFinmo. It remains separate from FinPilot AI and DarkLight.  
**Current release rule:** this document does not authorize merging PR #2, changing Render services, enabling providers, provisioning paid resources, or activating authentication.

## Product direction

Grow DarkFinmo from a finance-focused analysis website into a general-purpose **AI Data Scientist and Research Scientist workspace**. Finance remains one domain pack inside the wider product. The platform should help a user import data, understand it, test hypotheses, compare predictive models, research scientific literature, design experiments, run simulations, and produce reproducible reports.

“Add everything” is treated as a complete capability roadmap delivered in tested phases, not as a single unreviewed rewrite or a collection of empty navigation tabs.

## Product principles

1. **Evidence before explanation.** Numerical results must come from repeatable computations. Research answers must link to their sources. Predictions must expose the dataset, method, training window, evaluation window, baseline, metrics, uncertainty method, and limitations.
2. **No fabricated data or results.** Missing inputs, unavailable providers, weak samples, failed tests, or unsupported tasks produce a visible limitation or abstention—not a made-up number.
3. **Free-first and local-first.** Begin with browser-side analysis and public data sources. Do not require a paid model/API subscription. Large local models are optional downloads, not prerequisites for the basic product.
4. **Reproducibility.** Every analysis should record dataset fingerprint, schema, cleaning steps, algorithm/version, parameters, source timestamps, run timestamp, and exportable results.
5. **Safe by default.** Uploaded data stays in the browser unless the user deliberately chooses a connected service. User code is not executed on the application server. No real trades, live external actions, or unattended account changes.
6. **Build on the current working app.** Complete the existing Phase 1 web foundation first; keep the React migration isolated until its deployment gate is verified.

## Complete product workspace

### 1. Command Center and project workspace
- One home for projects, recent datasets, experiments, forecasts, saved papers, agent tasks, and reports.
- Create, rename, duplicate, archive, and export projects.
- Each project has a research question, goals, datasets, methods, notes, runs, outputs, and collaborators (collaboration is a later phase).
- Clear status for local-only, connected, unavailable, and experimental capabilities.

### 2. Data Studio — general data analyst
- Import CSV and JSON first; add XLSX and Parquet after parser and mobile-memory tests. Later connectors may include SQL databases and public datasets.
- Automatic schema detection, column types, row counts, date parsing, duplicates, missing-value profile, invalid values, outliers, and data-quality warnings.
- Summary statistics: count, mean, median, quantiles, variance, standard deviation, ranges, frequency tables, and distributions.
- Explore numeric, categorical, datetime, and text columns; correlations and pairwise comparisons; filters, sorting, grouping, joins, pivots, and derived columns.
- Interactive tables and plots: line, scatter, bar, histogram, box plot, heat map, and time-series charts.
- Natural-language questions should compile into a reviewable analysis plan/SQL or a deterministic operation, show the exact operation used, and let the user inspect the output.
- Export cleaned data, charts, summary tables, and a reproducible analysis report.

### 3. Prediction Lab — machine learning and forecasting
- Supported task families, introduced one by one: numeric regression, classification, time-series forecasting, anomaly detection, clustering, and dimensionality reduction.
- Explain target, features, exclusions, missing-value handling, feature transformations, data splits, and selected model.
- Compare simple baselines before more complex candidates. A complex candidate is not selected merely because it produces a prediction.
- Time-series work uses chronological expanding/rolling evaluation; random shuffling is prohibited for ordered forecasting data. Guard against target leakage and future-data contamination.
- Show out-of-sample metrics appropriate to the task: MAE, RMSE, MASE where valid, R-squared, precision/recall, F1, ROC-AUC where appropriate, calibration, confusion matrix, and anomaly false-positive rate.
- Predictions include a range only when the interval method is documented and evaluated. Do not label an uncalibrated heuristic as a confidence interval.
- A candidate that fails its baseline or data-quality gates is marked **not better than baseline** or **insufficient evidence**. Model cards record training/evaluation periods, sample counts, metrics, limitations, and version.
- Scenario and sensitivity analysis must be labeled as conditional simulations, not forecasts.

### 4. Research Desk — research scientist and literature review
- Search general web sources through the existing free metasearch path and scholarly metadata through public services such as OpenAlex and Crossref.
- Capture title, authors, DOI, venue, publication date, source URL, open-access/full-text link when supplied, retrieved timestamp, and metadata provider.
- Search, filter, deduplicate, save papers, build reading lists, and group findings by theme.
- Create evidence tables: question/claim, supporting source, method, sample, key result, limitations, and contradictory evidence.
- Generate literature-review outlines and summaries only from retrieved source material, with claim-level citations and a “not found in sources” response when unsupported.
- Never imply that metadata access grants rights to redistribute full paper text. Follow each full-text source's license.

### 5. Scientist Lab — hypotheses and experiments
- Turn a question into a structured research protocol: objective, hypothesis, rationale, variables, control groups, measurement, sample-size assumptions, inclusion/exclusion rules, analysis plan, confounders, ethics/safety checks, and stopping criteria.
- Lab notebook with dated entries, observations, attachments, protocols, experiment runs, and version history.
- Record results separately from hypotheses. Distinguish planned, observed, calculated, simulated, and externally sourced values.
- Compare experiments, record failed/negative results, and reproduce prior runs from saved parameters.
- Domain-specific templates for physics, chemistry, biology, environment, engineering, economics, and social science, each with appropriate safety and ethics rules.

### 6. Math, Simulation, and Computational Lab
- Unit conversion, equation solving, algebra, calculus helpers, linear algebra, descriptive/inferential statistics, probability, and numerical methods.
- Simulations: Monte Carlo, parameter sweeps, sensitivity analysis, deterministic systems, and simple agent-based models.
- Notebook-style workflow for code, equations, data, charts, narrative, and results.
- A browser sandbox may support Python/WASM for reproducible computation. It must run in a Worker with execution time/output limits, isolated filesystem, and networking disabled by default. No arbitrary user code runs on the shared Node server.

### 7. AI Scientist and agent team
- A coordinator breaks a request into auditable steps and selects tools; specialist roles are Research Librarian, Data Analyst, Statistician, ML Scientist, Domain Specialist, and Skeptical Reviewer.
- Agents exchange structured task outputs and cite the records or calculations they used. The Skeptical Reviewer checks leakage, unsupported claims, sample size, contradictory sources, and missing limitations.
- Every agent action is logged. Read-only analysis is the default; writes, publication, sharing, or external actions require explicit user confirmation.
- Agent scores are not treated as evidence of skill. Agent/model performance is measured on fixed benchmark tasks and held-out evaluation sets.

### 8. Optional on-device AI models
- Evaluate Hugging Face Transformers.js for task-specific browser models and WebLLM for optional local chat/agent inference.
- Detect hardware/runtime capability first. Provide a CPU/WebAssembly path where supported and an honest unavailable/unsupported fallback. WebGPU is optional, not required for the application to work.
- Model downloads are opt-in and disclose model name, size, license, purpose, device requirements, and cache controls before download.
- The default experience remains useful without downloading an LLM: deterministic analysis, reproducible statistics, source-backed research retrieval, and explicit templates work independently of generative models.
- Do not bundle large weights into the website or make mobile use depend on a multi-gigabyte model.

### 9. Knowledge, reports, and exports
- Searchable project library for datasets, papers, citations, notebooks, model cards, run logs, and reports.
- Export as CSV/JSON/Markdown initially; add XLSX, PNG/SVG, PDF, and notebook formats after export fidelity tests.
- Reports include methods, source citations, assumptions, reproducibility metadata, uncertainty, and limitations.
- Keep data lineage from original upload through cleaning, analysis, model, visualization, and report.

### 10. Domain packs
- **Finance:** preserve the current Market Explorer, financial research, risk and paper-trading demo. Forecasts remain separate from trade decisions; no real order execution.
- **General business/economics:** demand, capacity, sales, survey and operational analytics.
- **Natural sciences:** physics, chemistry, biology, earth/environmental science, and laboratory data.
- **Engineering/technology:** sensor data, reliability, optimization, and simulation.
- **Social science:** survey analysis, causal-design checklists, and transparent statistical models.
- Domain packs add vetted terminology, templates and validation rules; they do not bypass the common provenance, data quality, and evidence requirements.

## Technical architecture

- **Frontend:** continue React + TypeScript + Vite as an incremental migration. Add route-level workbenches only when they have working journeys and tests, not as empty links.
- **Core engine:** pure, versioned analysis modules with typed JSON input/output contracts. Start with browser-side computations for private user files; share the same algorithm tests between browser and Node where feasible.
- **Large datasets:** evaluate DuckDB-Wasm for local CSV/Parquet SQL and columnar processing. Use streaming/projection/limits and dataset-size warnings; browser/WASM memory is bounded and remote file access is constrained by CORS.
- **Research connectors:** small adapters with rate limits, cache, retries, source attribution, and timestamps. First-party public APIs are preferred; never put a provider secret in client code.
- **AI adapters:** provider-independent interface; local model first as an optional capability. Any remote model provider requires a separate cost/privacy/license review and explicit configuration.
- **Persistence:** keep data local initially. The separate Neon Auth + Data API plan remains only a candidate; do not turn it on until service configuration, trusted origins, email verification, row-level security, ownership isolation, deletion/export, and recovery are tested.
- **Security:** strict Content Security Policy; sanitize untrusted metadata; treat web pages and uploaded documents as untrusted input/prompt content; never execute downloaded code; protect against XSS, SSRF, cross-user data access, resource exhaustion, and accidental secret exposure.

## Free-first technology research

| Need | Candidate | Reason and constraint |
|---|---|---|
| Local tabular analytics | DuckDB-Wasm | Runs in the browser and reads CSV/Parquet/JSON; browser memory is bounded (WASM has a 4 GB ceiling and browsers may impose lower limits), threading is not universally available, and remote reads depend on CORS. Start with local uploads and bounded data. |
| Scholarly discovery | OpenAlex | Basic REST use is available without a key; a free API key raises limits, while larger use can be billable. Start with anonymous low-volume requests and respect usage limits. |
| DOI/publishing metadata | Crossref REST API | Public access needs no registration; public pool is limited, and polite pool uses a contact email. The API includes member-deposited metadata; abstracts may remain copyrighted. |
| Browser model inference | Transformers.js | Supports many NLP, vision and audio tasks; browser CPU/WASM is the default and WebGPU is optional/experimental in some browsers. Model-specific license and weight size still need review. |
| Forecast validation principles | Scikit-learn time-series validation guidance | Time-ordered splits avoid training on future data and evaluating on the past; preprocessing learned from training data must not leak into test data. |

Official references:
- DuckDB-Wasm limits: https://duckdb.org/docs/2.0/clients/wasm/troubleshoot
- OpenAlex API and free/keyless access: https://help.openalex.org/api/ and https://help.openalex.org/api/authentication/
- Crossref public access, rate limits and metadata: https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication and https://www.crossref.org/documentation/retrieve-metadata/rest-api
- Transformers.js tasks and runtimes: https://huggingface.co/docs/transformers.js/index and https://huggingface.co/docs/transformers.js/guides/webgpu
- Time-series cross-validation: https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html
- Data leakage prevention: https://scikit-learn.org/stable/common_pitfalls.html

## Delivery phases and release gates

### Gate 0 — Finish the existing website foundation (already in progress)
- Complete the draft React navigation migration in PR #2 only after reviewing the final diff, auth/account-panel configuration, browser/device behavior, and a safe isolated Render build.
- Confirm the existing preview and validation services' exact source branch, build command, commit, deployment, health JSON, and logs before any production-facing change.
- Keep the legacy page fallback and current service revision intact. No merge/deploy based solely on a green GitHub check.
- Do not switch authentication or Neon environment settings on as part of this gate.

### Phase 2 — Data Studio v1
- Deliver local CSV/JSON upload, type inference, data-quality profile, descriptive statistics, filtering, core charts, and downloadable results.
- Add generic time-series exploration and a clearly labeled baseline forecast only after chronological backtests and benchmark comparisons are included.
- Acceptance: browser-local file handling; no automatic upload; empty/malformed/large-file handling; reproducible deterministic results; test fixtures with missing values, duplicates, outliers, dates, constants, and mixed types; mobile layout; source/data lineage.

### Phase 3 — Predictive and ML workbench
- Add regression/classification, anomaly detection, clustering and time-series models in separate tested slices.
- Acceptance: correct task-specific metrics; baselines; holdout/cross-validation; no data leakage; stability tests; calibrated uncertainty where available; model cards; a model that underperforms the baseline cannot be promoted or presented as better.

### Phase 4 — Research Scientist
- Integrate Crossref/OpenAlex and improve general web research; capture DOI/source links and publication/retrieval times; create claim-to-source evidence tables and literature review drafts.
- Acceptance: citations resolve; source timestamps are visible; duplicates are handled; quota/rate-limit errors are graceful; no unsupported citation or fabricated metadata; content licensing is respected.

### Phase 5 — Scientist Lab and safe computational notebook
- Add hypothesis/protocol templates, dated lab notebook, experiment tracking, simulation, math tools, and a restricted browser computation sandbox.
- Acceptance: outputs distinguish observed/calculated/simulated values; runs are reproducible; sandbox blocks network/filesystem escapes and terminates runaway jobs; domain-specific safety checks are reviewed.

### Phase 6 — Optional on-device AI and multi-agent orchestration
- Add model capability detection, explicit local model downloads, specialist agents, structured plans, tool permissions, and adversarial review.
- Acceptance: core features still work with model downloads disabled; no hidden remote inference; no model-license ambiguity; mobile/WebGPU failures degrade safely; agent work is auditable and benchmarked.

### Phase 7 — Accounts, persistence, collaboration and domain packs
- Revisit Neon or another free-tier backend only after verifying current terms/limits and the actual account/workspace configuration. User files remain local by default unless selected for sync.
- Add authenticated private projects, dataset storage, version history, deletion/export, and collaboration only after row-level ownership and restore tests pass.
- Add domain packs as separate, reviewable releases.

## Definition of done for every feature

A feature is not complete just because a screen renders. It must have: (1) a working user journey; (2) documented inputs/outputs and source provenance; (3) automated unit, integration, security, and edge-case tests; (4) browser/mobile acceptance checks; (5) clear failure and empty states; (6) tested export/reproducibility where relevant; (7) verified deployment revision and health state; and (8) updated roadmap evidence.

## First implementation priority after Gate 0

Build **Data Studio v1** first. It is the shared foundation for every later prediction, scientific experiment, research workflow and domain pack. A reliable, auditable data analyst is more valuable than adding an ungrounded chat bot or a large model that can invent answers.
