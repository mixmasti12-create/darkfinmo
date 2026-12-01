# Phase 7B — Local model catalogue and install safety (Historical Research)

> **Current implementation:** The active Agent OS uses only the two approved 360M SmolLM2 WebLLM variants in the shared browser kernel. The former ONNX catalogue and its separate local model service are not the active Agent OS model workflow. See [Model Centre Phase 2](./model-centre-phase2.md).
Date: 2026-11-11
Branch: feat/phase7b-model-registry
Base: feat/phase7-local-ai-runtime

## Research selection
Initial candidate: HuggingFaceTB/SmolLM2-360M-Instruct, ONNX Q4 weight artifact, Apache-2.0, pinned to revision 6849e9f43f1a64e4604f0ef9d23adc8af4b4508f. The listed ONNX Q4 weight file is approximately 388,000,000 bytes (about 370 MiB); this is not the total model download. Tokenizer/configuration and runtime files are additional. The model card describes the 360M model family and assistive-use limitations.

## Implemented
- Immutable typed candidate registry with exact repository, revision, task, backend, artifact and license references.
- UI separates listed weight-file size from total package size.
- Download remains disabled until every required artifact, exact byte size and SHA-256 hash is independently verified.
- Tests cover pinning, license metadata, immutable registry and size formatting.

## Next slice before downloads
1. Retrieve the exact pinned repository tree and identify every required runtime/tokenizer artifact.
2. Verify byte sizes and SHA-256 hashes for every file.
3. Check Cache API/IndexedDB persistence and storage estimates.
4. Implement user-confirmed cancellable downloads, progress, hash verification, cache inventory, deletion and offline re-check.
5. Keep inference disabled until worker isolation, runtime version, memory caps and Android-device tests pass.

## Boundaries
No model weights in Render, auto-download, paid API, cloud inference, server execution of model output, dataset upload or external write actions. The catalogue entry is a candidate, not an installed model or an endorsement of scientific reliability.


## Cache safety controls added

- Inspect only the named `darkfinmo-local-models-v1` cache. The app does not enumerate unrelated origin caches.
- Clearing this cache requires an explicit browser confirmation and deletes only entries in that named cache.
- Cache inventory removes URL query strings before display to avoid exposing any signed-query data.
- Unit and Chromium smoke tests cover the ownership boundary and verify no model-host request occurs on app load or cache inspection.
