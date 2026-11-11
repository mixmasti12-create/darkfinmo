# Phase 9 — Reproducibility Bundles and Data Fingerprints

Date: 2026-11-11  
Branch: feat/phase9-reproducibility-bundles  
Base: feat/phase8-scientist-council

## Research basis

- The FAIR Guiding Principles emphasize rich metadata, interoperability, reuse and detailed provenance for research assets, including the algorithms and workflows that produced a result: https://doi.org/10.1038/sdata.2016.18
- W3C PROV-DM models provenance using entities, activities and agents, including relations showing which entities were used and generated: https://www.w3.org/TR/prov-dm/
- National Academies reproducibility guidance recommends documenting the data, computational methods, parameters, environment and relevant analytic decisions needed to repeat a computational result: https://www.nationalacademies.org/read/25303/chapter/14

## Implemented in this slice

- Versioned \`darkfinmo.reproducibility.v1\` JSON export.
- Canonical stable JSON representation with sorted object keys.
- SHA-256 fingerprint for the parsed dataset representation (headers, delimiter, header flag and cells) using Web Crypto.
- SHA-256 bundle fingerprint over the export payload, excluding its own integrity metadata.
- W3C PROV-inspired entities, activities and software-agent references for Data Studio, ML Workbench and Scientist Council.
- Aggregate profile, numeric statistics and correlations; dataset row count is metadata named `rowCount`, not a row payload.
- Experiment metadata, parameters, split definitions, metrics, baseline metrics and warnings; raw row-level predictions are excluded.
- Council findings, evidence register, plan and ordered audit trail are included when a council run exists.
- No raw CSV rows or per-row predictions are written to the exported bundle.

## Privacy and limits

- Dataset rows are used in memory only to compute the content fingerprint. They are not returned in the bundle or sent to a service.
- Dataset hashing is skipped above 20 MiB source-file size to bound Web Crypto memory usage; the bundle still exports with an explicit status.
- A fingerprint identifies the parsed representation, not the original file byte-for-byte and not the authenticity or correctness of the source.
- The export does not include original CSV, source code, lockfiles, OS/hardware or all runtime dependencies; it is an audit/provenance package, not guaranteed bit-for-bit replay.
- Filenames and schema labels are included for traceability. Review the export before sharing it.

## Verification

- Unit tests cover stable canonicalization, content-sensitive fingerprints, provenance relations, council inclusion, prediction/row exclusion and hashing-unavailable/oversized-file fallbacks.
- Chromium QA checks bundle export and mobile/accessibility behavior.
- Typecheck, full test suite, production build and built-server/API smoke checks must pass.

## Release boundary

No server persistence, remote inference, data upload, model download, production deployment or main merge is performed in this phase.
