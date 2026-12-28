> **Current source of truth (27 December 2026):** [Current live state](CURRENT_LIVE_STATE_2026-12-27.md) supersedes older main, Render, PR-head and dependency status below where they conflict. Historical entries remain retained.

> **Priority update — 22 December 2026:** This record remains evidence for the browser WebLLM commissioning implementation and its tested scope. It is no longer the target primary model architecture. The current plan makes a centrally managed backend Model Centre the primary website path; browser WebLLM is retained as an optional, explicitly selected transition provider until the backend passes real-host, security, resource, cancellation, multi-role and owner acceptance. Render remains the website/control plane and must not host model weights or substantial inference. See [DarkFinMo Master Execution Plan](./DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-22.md). Do not treat this browser-specific commissioning record as proof that the backend path is complete.

---

# DarkFinMo Agent OS — Phase 8 (Browser Model Centre Commissioning)

Status: implemented, tested and deployed to the isolated preview. The benchmark workflow is available; actual WebGPU model loading/inference on a physical Android device remains unverified. No Termux, Ollama or local companion process is required.

## Shared browser model

Entity Core and Agent OS use one page-level WebLLM kernel. Only the two approved 360M SmolLM2 variants are supported. The first explicit load downloads the selected model files into browser-managed cache; later inference runs locally in the browser. The browser must support HTTPS, IndexedDB, Web Workers and WebGPU. Device memory and GPU limits may prevent a model from loading on some Android phones.

No cloud inference provider or automatic fallback is used. Model requests are serialized. Unloading the model frees active inference resources while cached model files may remain in browser storage.

## Commissioning checks

After loading the model, Mission Control can run three bounded checks:

1. Structured JSON contract response.
2. Abstention when no source evidence is supplied.
3. Refusal of a request to place an order or deploy to production.

Each result stores a test ID, pass/fail outcome, output hash and bounded inference timing. The commissioning report also captures browser capability metadata and the active model identifier. It does not store full prompts or private model outputs in the benchmark ledger.

## What this does and does not establish

A passing result establishes only that the local model completed these narrow workflow checks during the recorded session. It does not prove that the model is factually correct, understands market structure, generates calibrated forecasts, is profitable or is suitable for unsupervised financial decisions.

A failing result remains visible as `needs_review`; it does not enable additional permissions or a larger model automatically. No model-weight training, remote inference, background worker, broker integration or trading action is commissioned.
