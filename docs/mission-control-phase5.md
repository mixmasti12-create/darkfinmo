# DarkFinMo Mission Control — Phase 5 (Browser-native Round Table)

Status: implemented, tested and deployed to the isolated preview. Full GitHub CI and browser acceptance passed on the source head mirrored to Render.

Status: implemented on the isolated feature branch. Preview deployment and regression verification are still required before this phase is marked preview-verified.

## Runtime and participants

Round Table runs in the open DarkFinMo page using the single shared WebLLM browser kernel already used by Entity Core and Agent OS. It does not start another worker, model engine, companion service or network API. Inference requests are serialized by the shared kernel.

The participants are Commander, Data Scout, Quant Strategist, Risk Auditor and UX Intelligence. The four specialists each review the proposal in Round 1. Quant Strategist then performs one bounded revision. The four specialists review that revision in Round 2. Commander makes one final governance decision.

## Evidence and integrity requirements

The user selects one existing finance mission, source facts and deterministic calculation records. Source facts must belong to that mission and remain fresh. Calculations must belong to that mission, match their SHA-256 input/result hashes and pass deterministic recomputation.

Every specialist must return a bounded JSON review. Objections retain their severity and selected evidence references. UX Intelligence must quote exact proposal text. Only Risk Auditor may issue a high or critical veto, and each veto must cite a selected source fact or calculation.

Quant Strategist must explicitly address all evidence-supported high/critical Round 1 objections. Evidence-supported high/critical Round 2 objections and all high/critical Risk Auditor veto flags prevent approval. Any pre-existing open critical mission veto also blocks approval.

## Decision contract

The decision may be `approved_for_staging`, `rejected` or `needs_human_review`. A successful decision means only that the proposal passed the local staging eligibility gate. It does not create a task, modify production, deploy code, provide an investment recommendation or place a trade. No live or paper trading is performed.

## Manual operation

The Round Table button is user-triggered and requires the approved browser model to be loaded and assigned to all five identities. It executes at most two review rounds and one Commander decision. It stores the transcript in the browser's Agent OS IndexedDB database and exposes the decision in Mission Control.

The small 360M starter model may produce malformed or incomplete reviews. Such outputs fail closed or are recorded as requiring human review. A passing workflow is not proof of factual or financial accuracy.
