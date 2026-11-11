# Phase 7B — Opt-in Local Model Manager

Date: 2026-11-11  
Branch: feat/phase7b-model-manager  
Base: feat/phase7-local-ai-runtime @ 7907c3b9

## Research findings

### Runtime
- Transformers.js runs models in-browser through ONNX Runtime; browser inference defaults to CPU/WASM and can optionally use WebGPU.
- Quantized weights reduce transfer size and can improve browser suitability, but actual memory also includes tokenizer/runtime, activations, KV cache and application overhead.
- Transformers.js can cache model files and WASM assets through the browser Cache API. Its documented environment settings include useBrowserCache, useWasmCache, and a cache key. These caches can help offline reuse but do not guarantee permanent retention.
- WebGPU support is browser/device dependent and remains an optional acceleration path.

### Candidate for controlled compatibility experiment
- Candidate: andrzej/SmolLM2-135M-ONNX, int8 ONNX artifact.
- Model card declares Apache-2.0 and identifies the source as onnx-community/SmolLM2-135M-ONNX, source revision d0ae6834f1df45e0e95b5fdae95e536f9ca7cd3f.
- This is a very small general English model, not a financial analyst or a scientifically validated reasoning model. It must only be evaluated as a runtime/UX smoke-test candidate.
- The public model-card evidence retrieved for this phase did not provide a complete verified byte total for every required runtime/tokenizer/model file, a pinned mirror commit, and a per-file checksum manifest. Therefore this phase must NOT enable an install button or advertise a precise download size until that manifest is verified.
- Do not infer runtime RAM from parameter count or storage quota.

### References
- Transformers.js overview: https://huggingface.co/docs/transformers.js/en/index
- Transformers.js environment/cache controls: https://huggingface.co/docs/transformers.js/en/api/env
- Transformers.js WebGPU guidance: https://huggingface.co/docs/transformers.js/guides/webgpu
- Candidate model card: https://huggingface.co/andrzej/SmolLM2-135M-ONNX
- Candidate upstream repository: https://huggingface.co/onnx-community/SmolLM2-135M-ONNX
- Browser storage quotas and eviction: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria

## Implementation plan

1. Add a typed, allowlisted model catalog. Each record must state task, intended use, limitations, license, source revision and verification status.
2. Default all models to not-installed; do not fetch or download anything on app load.
3. Show model eligibility separately from device readiness. Device readiness is not a performance guarantee.
4. Provide a browser-cache inventory for DarkFinMo's own named cache only; never enumerate or delete unrelated origin caches.
5. Allow deletion only for the app-owned model cache and only after explicit user confirmation.
6. Never store datasets, credentials, research notes or user prompts in the model cache.
7. Do not expose an Install action until the exact model files, immutable source revision, sizes and SHA-256 hashes are reviewed and committed.
8. Do not let an LLM run tools, scripts, network calls, file access or trading actions. Future orchestration will use an explicit tool allowlist and independent evidence checks.

## Release gates

- No paid API, secret, server inference, database migration or model weights in Git.
- No model auto-download and no model request before user consent.
- No claim of full offline operation until the application shell, runtime binaries and model assets are all verified available offline.
- No claim that this model is suitable for financial decisions or scientific discovery.
- CPU/WASM deterministic application functionality must continue if local AI is unsupported.
- The candidate remains blocked from installation pending the manifest evidence above.