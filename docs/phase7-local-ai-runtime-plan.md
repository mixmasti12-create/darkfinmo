# Phase 7 — Local AI Runtime Readiness (Historical Research)

> **Current implementation:** This historical ONNX/WebAssembly comparison is retained as research. The active Agent OS uses the page-level shared WebLLM Browser Model Kernel documented in [Model Centre Phase 2](./model-centre-phase2.md) and [Browser-native Phases 5–8](./browser-agent-os-phases5-8.md). Do not install an Ollama or Termux companion for the current product.

Date: 2026-11-11  
Branch: feat/phase7-local-ai-runtime  
Base: feat/phase6-research-desk

## Research decision

Use a two-tier, optional browser runtime instead of depending on a remote inference API:

1. **Portable inference:** Transformers.js backed by ONNX Runtime Web with WebAssembly (CPU) as the baseline. The ONNX Runtime support matrix lists WebAssembly for Chrome/Edge Android, Chrome/Edge iOS, Safari iOS/macOS, Firefox and desktop Chromium. This is the broadest browser path, but actual model size, operator coverage, speed and device memory still require per-model testing.
2. **Accelerated inference:** WebGPU when a real adapter and device can be created. It is optional. ONNX Runtime documents WebGPU on desktop Chromium and Android Chromium, while the browser matrix does not list it for iOS Safari or Firefox. Do not require it for the app to load.
3. **Generative local LLM:** evaluate WebLLM as a separate opt-in adapter. It requires a WebGPU-compatible browser and downloads the selected model on first use. First-load time and model memory are material constraints; never bundle weights into the web deployment.

Official references:
- ONNX Runtime Web support matrix: https://onnxruntime.ai/docs/get-started/with-javascript/web.html
- ONNX Runtime Web in-browser inference: https://onnxruntime.ai/docs/tutorials/web/
- Transformers.js: https://huggingface.co/docs/transformers.js/en/index
- Transformers.js WebGPU guide: https://huggingface.co/docs/transformers.js/guides/webgpu
- WebLLM setup: https://webllm.mlc.ai/docs/user/get_started.html
- WebLLM model loading: https://webllm.mlc.ai/docs/user/basic_usage.html
- Browser storage and eviction: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- Worker execution model and CSP: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers

## Implemented in this slice

- A user-initiated browser capability check for secure context, Worker, WebAssembly, WebGPU adapter/device creation, IndexedDB, Cache Storage, connection hint and origin storage estimate.
- A test device is immediately destroyed after WebGPU detection.
- GPU/storage failures are reported as unavailable rather than guessed.
- The UI says no model is downloaded or running. The check does not upload data, contact a model provider, or trigger model downloads.
- CPU/WASM is the fallback; WebGPU is optional.
- Storage estimates are explicitly origin-level and do not guarantee model capacity or retention.

## Why model inference is not silently enabled yet

- The existing CI runner can validate code, but it cannot validate a user's Android GPU, available RAM, thermal behavior or actual persistent-storage capacity.
- WebGPU support is not uniform across mobile/desktop browsers.
- Browser storage is best-effort by default and may be evicted; users can clear it. A model cache is not a durable backup.
- A model's exact quantization, license, weight size, prompt template, tool-calling behavior and model-card requirements must be reviewed before presenting it as an AI scientist.
- A 0.5B–8B parameter label is not a reliable download-size estimate. Model weights, runtime buffers, KV cache and browser overhead all matter.

## Next release slices

### Phase 7B — Opt-in model manager
- Choose one compact, license-reviewed model from a pinned model record.
- Show exact source, license, quantization, measured download bytes, cache location and required browser backend before download.
- Download only after user action; show progress, cancel, retry, delete-cache, and verify local availability on next visit.
- Keep CPU-only deterministic features usable if download, storage, WebGPU or model initialization fails.

### Phase 8 — Auditable multi-agent research execution
- Orchestrator creates a typed plan with bounded steps and budgets.
- Specialist roles: Research Librarian, Data Analyst, Statistician, ML Scientist, Domain Specialist and Skeptical Reviewer.
- Each role returns structured JSON with evidence IDs, tool call IDs, assumptions, limitations and status.
- The Reviewer can veto unsupported claims, data leakage, small samples, missing citations or model output without evidence.
- Model text is untrusted input; agents may only call explicitly registered tools. No direct network, filesystem, shell, credentials or server execution from a model.
- No autonomous live trading or external write actions.

## Release and privacy boundaries
- No required paid API, no provider secret, no raw dataset upload, no cloud inference, no real trading, no server-side execution of model-generated code.
- Model download is opt-in and may require an internet connection; already cached model inference may work offline only while app assets and model weights remain available.
- Browser local storage can be removed by the user or evicted by the browser; users must be able to export important reports.
- Superseded as an implementation specification by the browser-native Model Centre. The active browser model is user-loaded and shared by Entity Core and Agent OS. Actual on-device WebGPU compatibility still requires testing on each target device.
