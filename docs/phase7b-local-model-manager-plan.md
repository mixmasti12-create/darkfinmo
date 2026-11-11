# Phase 7B — Opt-in local model manager

Date: 2026-11-11  
Branch: feat/phase7b-local-model-manager  
Base: feat/phase7-local-ai-runtime

## Model choice

- Runtime: Transformers.js 3.8.1 with ONNX Runtime Web.
- Model: \`onnx-community/SmolLM2-360M-Instruct-ONNX\`, revision \`fe7c7db\`.
- Licence lineage: SmolLM2-360M-Instruct is Apache-2.0. The ONNX Community repository identifies the source family; verify the repository and upstream model notices before any redistribution.
- WASM/CPU model file: \`onnx/model_q4.onnx\`, about 386 MB.
- WebGPU model file: \`onnx/model_q4f16.onnx\`, about 272 MB; offered only after the browser reports WebGPU shader-f16 support.
- Quantized file sizes are weights only. Tokenizer, config, ONNX Runtime assets, memory buffers and browser cache consume additional storage.
- English-focused and intentionally small; this is a drafting assistant, not an autonomous scientist, evidence verifier or finance advisor.

Sources:
- Transformers.js 3.8.1: https://huggingface.co/docs/transformers.js/v3.8.1/index
- dtype choices: https://huggingface.co/docs/transformers.js/v3.8.1/en/guides/dtypes
- worker/React integration and progress callback: https://huggingface.co/docs/transformers.js/v3.8.1/tutorials/react
- model files and measured sizes: https://huggingface.co/onnx-community/SmolLM2-360M-Instruct-ONNX/tree/main/onnx
- upstream model licence and limitations: https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct
- ONNX Runtime Web browser support: https://onnxruntime.ai/docs/get-started/with-javascript/web.html
- browser storage quotas/eviction: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria

## User journey

1. The user checks device readiness.
2. The app shows the selected backend and approximate model-weight download.
3. The user explicitly starts the download. The app shows per-file progress; the model is not bundled in the website build.
4. The runtime loads inside a dedicated browser Worker. CPU/WASM is the portable fallback; WebGPU q4f16 is only selectable when shader-f16 is detected.
5. The user types a standalone prompt. DarkFinMo does not attach or send the imported dataset automatically.
6. Output is presented as an unverified draft and is not added to the evidence register.
7. The user can unload model memory or clear only DarkFinMo's dedicated browser cache.

## Security, privacy and storage

- Model weights are fetched directly from the Hugging Face Hub only after explicit user action; prompts and generated text remain within the browser Worker and are not submitted to a remote inference service.
- The model has no tool definitions or ability to access files, browser storage, network APIs or server credentials through the orchestrator. It only generates text from the submitted prompt.
- Model downloads are pinned to a specific repository revision. The UI displays the repository, revision, licence lineage and approximate weight size.
- Model files are stored in a dedicated named Cache API cache. Clearing it does not delete other site/browser caches.
- Browser storage is best-effort and may be evicted or cleared. A cached model may need to be downloaded again. Offline loading is possible only while all required model and runtime assets remain cached.
- The application remains usable when no model is downloaded, WebGPU is unavailable, or the model cannot load.
- No real trading, external write action, autonomous publication, paid inference or server-side model execution is introduced.

## Test and release gates

- Worker protocol unit tests validate request bounds, single-flight access, load failure cleanup, output size bounds and cache-delete rules.
- Chromium QA checks that no model download happens during app startup, no raw dataset is submitted, the download requires an explicit user click and prompt controls remain disabled until loaded.
- CI typecheck, unit tests, production build and built-server smoke checks must pass.
- Live-device testing across Android Chrome, iOS Safari and desktop Chromium is still required; GitHub-hosted Chromium CI cannot prove performance on the user's phone.
- PR remains a draft stacked on Phase 7. No main merge or Render deployment in this slice.
