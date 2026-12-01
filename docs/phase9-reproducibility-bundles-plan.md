# Phase 9 — Reproducibility Bundles and Data Fingerprints

Status: implemented and preview-verified. The full CI and browser workflow passed on the feature source head; reproducibility exports are available from Scientist Lab.

Status: implemented and preview-verified on the current source snapshot. Unit tests and Scientist Lab browser export/accessibility acceptance passed in GitHub Actions.

## Research basis

- The FAIR Guiding Principles emphasize rich metadata, interoperability, reuse and detailed provenance for research assets, including the algorithms and workflows that produced a result: https://doi.org/10.1038/sdata.2016.18
- W3C PROV-DM models provenance using entities, activities and agents, including relations showing which entities were used and generated: https://www.w3.org/TR/prov-dm/
- National Academies reproducibility guidance recommends documenting the data, computational methods, parameters, environment and relevant analytic decisions needed to repeat a computational result: https://www.nationalacademies.org/read/25303/chapter/14

## Implemented capability

- Versioned `darkfinmo.reproducibility.v1` JSON export with canonical stable JSON and SHA-256 fingerprints.
- Dataset fingerprint covers the parsed representation (headers, delimiter, header flag and cells). Bundle fingerprint covers the export payload, excluding its own integrity metadata.
- W3C PROV-inspired entities, activities and software-agent references for Data Studio, ML Workbench and Scientist Council.
- Aggregate profile, numeric statistics and correlations; row count is metadata, not a raw data payload.
- Experiment metadata, parameters, split definitions, metrics, baseline metrics and warnings; raw row-level predictions are excluded.
- Council findings, evidence register, plan and ordered audit trail are included when a council run exists.
- Import verification recomputes bundle integrity and reports failures rather than treating a matching hash as proof of source authenticity.

## Privacy and limits

- Dataset rows are used in memory only to compute the content fingerprint. They are not returned in the bundle or sent to a service.
- Dataset hashing is skipped above 20 MiB source-file size to bound Web Crypto memory usage; the bundle still exports with an explicit status.
- A fingerprint identifies the parsed representation, not the original file byte-for-byte and not the authenticity or correctness of the source.
- The export does not include original CSV, source code, lockfiles, OS/hardware or all runtime dependencies; it is an audit/provenance package, not guaranteed bit-for-bit replay.
- Filenames and schema labels are included for traceability. Review the export before sharing it.

## Verification

Unit tests cover stable canonicalization, content-sensitive fingerprints, provenance relations, council inclusion, prediction/row exclusion and hashing-unavailable/oversized-file fallbacks. Chromium QA checks bundle export and mobile/accessibility behavior. Typecheck, full suite, build and built-server smoke remain required acceptance gates.

## Release boundary

Feature-branch only. No server persistence, remote inference, data upload, production deployment or main merge is part of this phase.
