# Scientist Lab v1 — research and implementation plan

Research date: 2026-11-09

## Research reviewed

Targeted research covered scientific reporting, reproducibility, data stewardship, causal limits, and statistical interpretation. Primary/authoritative sources reviewed:

- Wilkinson et al. (2016), FAIR Guiding Principles: https://www.nature.com/articles/sdata201618 — reusable research needs structured metadata, provenance and clear stewardship; FAIR does not mean private datasets must be publicly uploaded.
- American Statistical Association (2016), Statement on Statistical Significance and P-Values: https://www.amstat.org/asa/files/pdfs/P-ValueStatement.pdf — a p-value alone does not measure hypothesis truth, effect size or scientific importance; full context and transparent reporting matter.
- Munafò et al. (2017), A Manifesto for Reproducible Science: https://www.nature.com/articles/s41562-016-0021 — methods, reporting, reproducibility, evaluation and replication all affect the reliability of findings; data dredging and HARKing can mislead.
- Amrhein, Greenland and McShane (2019), Scientists Rise Up Against Statistical Significance: https://www.nature.com/articles/d41586-019-00857-9 — avoid binary claims based on arbitrary significance thresholds; uncertainty and context matter.
- Government of Canada, Scientific Method: https://science.gc.ca/site/science/en/office-chief-science-advisor/scientific-integrity/resources-and-tools-effective-science-advice/science-shorts-2-scientific-method — distinguish observation, hypothesis, test, analysis and conclusion.
- MLflow Tracking documentation: https://mlflow.org/docs/latest/tracking/ — record run parameters, metrics, timestamps and provenance so experiments can be inspected and compared.
- FAIR and reproducibility principles are applied locally: DarkFinMo exports metadata/report provenance but does not publish or upload the user's dataset.

## Product boundary

Scientist Lab v1 is a deterministic, rule-based research assistant. It is not a generative LLM, an autonomous laboratory, a causal-discovery engine, or a peer-reviewed scientist. It turns the current Data Studio profile and in-memory ML experiment history into evidence-linked observations, candidate hypotheses and suggested follow-up tests.

It must never present a hypothesis as a finding, correlation as causation, a holdout metric as proof of future performance, or a generated report as independent replication. It does not compute p-values or label findings statistically significant.

## Report structure

1. Research question supplied by the user (optional; included as context, not semantically interpreted).
2. Dataset context: file name, row/column counts, schema/type summary, and analysis timestamp. No raw rows or raw category values.
3. Observations: measurable data-quality issues, missingness, duplicates, constant/mixed columns, outlier flags, and sufficiently supported pairwise associations.
4. Candidate hypotheses: explicitly labeled as untested, each linked to one or more evidence IDs and a suggested test.
5. Model/forecast review: latest in-memory experiment summaries, candidate-versus-baseline results, split method, and warnings.
6. Follow-up plan: practical checks such as verifying source records, examining missingness by group/time, checking confounders, predefining one relationship, collecting more observations, and validating on a fresh holdout.
7. Limitations: observational data, multiple comparisons, small samples, holdout reuse, no causal identification, no external data, and no independent replication.

## Evidence and hypothesis rules

- Every generated observation carries a stable evidence ID, a metric/value, its sample count where relevant, and its source section.
- A correlation may be highlighted as a candidate association only when its absolute value and sample count meet conservative rule thresholds. Small-sample correlations are explicitly marked exploratory.
- The report warns that scanning many pairs increases the chance of seeing chance patterns. It does not use a p-value threshold or claim significance.
- Outlier flags use Data Studio's IQR rule and are never treated as proof of erroneous records or removed automatically.
- Missingness counts do not identify whether data are missing at random; the report suggests inspecting missingness by time/group/source.
- A candidate model is described as having beaten or not beaten its chosen baseline on a particular holdout, not as generally accurate or production-ready.
- The report can summarize at most the latest 20 in-memory experiments. Changing or clearing the dataset clears that session history.
- The report and JSON export contain metadata, observations, hypotheses, configuration and aggregate metrics, not raw dataset rows or full prediction rows.

## Experiment history and privacy

- Store a bounded history of up to 20 model runs in module memory only.
- Keep the source dataset in the existing in-memory dataset session only.
- No localStorage, IndexedDB, cookies, server persistence, telemetry upload, paid API or external model call.
- Export report Markdown and JSON on explicit user action.
- Include report generation time, engine version, source filename, row/column counts, target/features, split method, seed, model names and metrics so the analysis can be reconstructed from the same local input.

## Implementation modules

- experiment-session.ts — bounded in-memory history and change notifications.
- scientist-engine.js / scientist-engine.d.ts — deterministic report generation from Data Studio profile and experiment summaries.
- scientist-lab.types.ts — report/evidence/hypothesis types.
- scientist-lab.tsx / scientist-lab.css — question context, report sections, evidence links and exports.
- scripts/scientist-engine.test.mjs — evidence traceability, quality observations, cautious hypotheses, experiment comparisons, multiple-comparison caveats, and privacy tests.

## Acceptance tests

1. Missing values, duplicate rows, constant/mixed columns and IQR flags produce evidence-linked observations.
2. Strong pairwise correlation is labeled a candidate association and includes a non-causality caveat.
3. Small-sample correlation is marked exploratory; multiple comparisons caveat appears when many pairs are inspected.
4. Hypotheses are separate from observations and each hypothesis references valid evidence IDs plus a suggested test.
5. Regression/classification results are described only relative to their holdout and baseline.
6. Forecast report clearly identifies one-step rolling-origin scope and does not imply multi-step forecast certainty.
7. Report exports include provenance and aggregate metrics but no raw rows or full prediction arrays.
8. Bounded experiment history holds at most 20 records and is cleared with the dataset session.
9. Browser: import data, run models, generate report, export Markdown/JSON, scan accessibility, check mobile layout and verify no network upload or persistent storage.

## Completion criteria

Scientist Lab v1 is complete when all unit, typecheck, build, built-server, browser and accessibility checks pass; its report can be generated from a dataset and ML run without re-uploading; exports contain provenance but no raw data; and the feature remains local-first. Production preview/deployment is a separate release gate.


## Additive statistical inference tools

The Scientist Lab now separates two designs that must not be mixed:

- **Independent groups:** a pooled two-sided permutation test for the mean difference and a percentile bootstrap interval. Use only when observations are independent and exchangeable between groups under the null.
- **Paired before/after:** each row is one matched unit. A sign-flip permutation test swaps the before/after labels within each pair; all (2^n) patterns are enumerated for up to 16 pairs, and a seeded Monte Carlo approximation is used above that limit. The paired bootstrap resamples whole within-row differences, not the two columns independently.

The paired tool requires at least five complete pairs, caps analysis at 2,500 pairs, excludes rows with incomplete/non-finite values, and reports the number excluded. It warns that row alignment must represent real matched units, exchangeability is required for the test, before/after differences do not establish causality, and repeated testing across many column pairs raises multiplicity concerns. The displayed bootstrap interval uses the percentile method and is not guaranteed to be reliable for very small or highly skewed samples.

Research basis for the paired design and its exact/Monte Carlo boundary: SciPy's paired permutation mode explains that observations are swapped within their matching pairs and that exact enumeration is feasible only for small (2^n) spaces. Its bootstrap guide distinguishes percentile intervals from BCa/basic alternatives: https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.permutation_test.html and https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.bootstrap.html.
