# Indian issuer filing import v1

**Status:** Merged to GitHub `main` by PR #88 in commit `fab26be4654df4a2d9d4fb01143080e4270657ce` and live in active Render deployment `dep-dc4qbgnhud4s73e87pm0` (2026-11-27 15:47:56 UTC), from GitLab mirror commit `a88c80cd77dab4ea01ce4c58b7016c8660eae8d7`.

## Purpose

Stock Intelligence can resolve an NSE or BSE equity and show the exchange's official filing portals. Those links are navigation only. The importer adds a user-controlled, browser-local way to inspect a filing file after the user has downloaded it from an exchange or issuer source.

## Supported input

- XBRL instance XML files (`.xml` or `.xbrl`) with XBRL contexts, units and numeric leaf facts.
- A normalized CSV using the downloadable DarkFinMo issuer-facts template. The template contains zero-valued placeholder rows, not sample company figures; users must replace each placeholder from the original document. Required columns: `concept,value,unit,period_end,period_type`. Optional columns retain period start, context ID, decimals, dimensions and human label.
- 5 MiB per file and at most 20,000 numeric facts. The XML parser also bounds the element count.
- NSE/BSE equity issuers only. The importer is shown only when Stock Intelligence has an exchange filing guide and a resolved issuer.

## Captured provenance

Each export records the resolved reference-catalogue symbol/company/exchange, declared currency, user-entered source URL, filing date, reporting period end, original/revised status and revision date, audit status, standalone/consolidated basis, source filename and byte length, SHA-256 content fingerprint, XBRL entity identifiers, context IDs, instant/duration period, dimensions, full unit and original lexical numeric value.

All source, issuer and filing claims remain `user_supplied_unverified`. A catalogue match is reference metadata, not independent proof of current listing or issuer identity. The importer does not authenticate the URL, check the document against NSE/BSE, decide whether an amendment supersedes an earlier filing, or determine the audit/basis labels. The user must verify these against the original filing before exporting the record.

## Local validation

The importer rejects malformed dates and numeric values, malformed CSV columns, malformed XML namespace bindings, non-XBRL root namespaces, missing XBRL contexts/units, unresolved context/unit references, duplicate context/unit IDs, conflicting facts with the same concept/context/unit/period/dimensions, oversized files, invalid HTTPS URLs, custom XML entities/DOCTYPE declarations and unsupported file formats.

It flags comparative reporting periods, currencies that differ from the declared filing currency, mixed-currency facts, duplicate identical facts, and unknown audit or reporting basis. It preserves each taxonomy tag as raw source data. It does not automatically map issuer taxonomy concepts to revenue, profit, assets or other DarkFinMo metrics and does not attempt accounting-statement reconciliation.

## Explicit exclusions

This v1 does **not** support Inline XBRL HTML, ZIP packages, PDF extraction, arbitrary NSE/BSE filing-list CSV exports, taxonomy/schema validation, calculation-linkbase validation, custom taxonomy mapping, or automatic fundamental extraction. In particular, a financial-results CSV export from an exchange is not necessarily a facts table and must not be uploaded as though it were the normalized template.

No file is uploaded, saved to Neon, persisted to the account, or sent to a server. No API key is needed. The export is a local evidence bundle for human review. Its numeric values are not wired into Stock Intelligence fundamentals, model training, scenario analysis, forecast evaluation or investment planning.

## Security and financial safety

The parser is local and bounded. It does not resolve network resources, follow entity declarations or fetch links. Custom XML entities and DOCTYPE declarations are rejected. Only predefined XML entities and numeric character references are decoded. The source file is not modified.

A SHA-256 fingerprint identifies the imported UTF-8 file content; it does not authenticate the publisher, validate the filing, establish data rights, or prove that figures are correct. The export's validation status is only a parser/review status, never an audit opinion or financial-data verification state.

## Verification

Automated unit tests cover XBRL contexts, units, facts, periods, dimensions, currency warnings, normalized CSV, source metadata, file fingerprint, malformed data, unsafe XML, duplicate/conflicting facts and forecast ineligibility. The Stock Intelligence browser test imports a fixture XBRL instance on a narrow mobile viewport and verifies the parsed fact table, review boundary and JSON export. Full CI and browser checks are required before merge.


## Production release

The browser-local importer is included in the active production build. GitHub CI run [46027327478](https://github.com/mixmasti12-create/darkfinmo/actions/runs/46027327478) passed typecheck, the full test suite, production build and built-server smoke checks on the merged main commit. Browser acceptance run [46027327552](https://github.com/mixmasti12-create/darkfinmo/actions/runs/46027327552) passed the importer and mobile browser workflow. Production release verification run [46028583848](https://github.com/mixmasti12-create/darkfinmo/actions/runs/46028583848) then confirmed the deployed importer bundle and release identity. Render's active production build reported 428 tests passed, zero failed, followed by a successful Vite build and built-server smoke check.

The importer remains a local review/export workflow only. Imported facts are unmapped and do not feed fundamentals, scenarios, forecasts, investment plans or model training.
