# DarkFinMo Agent OS — Browser-native Phases 5–8

The original Phase 5–8 companion plan assumed a local daemon and Termux/Ollama. That implementation path is not used by the browser-first product. These four phases are implemented with one shared, page-level WebLLM kernel, IndexedDB persistence and explicit user actions.

| Phase | Browser capability | Activation boundary |
|---|---|---|
| 5 — Round Table | Two specialist review rounds, one Quant revision, one Commander decision, evidence/hash checks and Risk Auditor veto | User starts one debate; approval is staging-only |
| 6 — Manual dispatch | Rotating foreground cycle, one attempt per specialist, up to four attempts | User clicks once; page must remain open |
| 7 — Learning & Doctrine | Mission post-mortem, up to three source-linked candidates, separate Risk Auditor review and Commander decision | Manual review and explicit approval; writes private memory only |
| 8 — Model commissioning | Shared browser model capability checks, structured output, abstention and refusal benchmarks, SHA-256 records | User explicitly loads the model and starts checks |

## System separation

Entity Core and Agent OS keep separate identity, storage namespaces, objectives and execution history. They share only the browser model kernel, whose request queue serializes inference to conserve device resources. Private memory is not copied between systems by default.

## Global non-goals

No Termux or local companion workflow, no remote AI API, no automatic scheduling, no cron or background worker, no paper/live trading, no broker orders, no secret changes and no production deployment. The starter model is an interface/runtime capability, not a finance-grade model.
