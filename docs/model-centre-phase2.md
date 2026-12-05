# DarkFinMo Model Centre — provider-neutral contract

Status: the provider-neutral catalogue contract is implemented in source. It standardizes model identity, execution locality, capability declarations and availability metadata. It does **not** merge browser and Node inference into one process or make either runtime remotely reachable from the other.

## One descriptor, separate execution planes

Every registered local model is represented by a versioned descriptor with a stable `modelRef`:

`providerId:modelId`

Current provider identifiers are:

- `webllm-browser` — WebLLM running in the active browser tab or Android WebView, using the page-owned Web Worker and WebGPU where supported
- `ollama-loopback` — Ollama reachable only on the Node host's loopback interface
- `llama-cpp-loopback` — llama.cpp server reachable only on the Node host's loopback interface

The descriptor records the provider and model IDs, a stable reference, execution location, locality, installed/loaded/compatible flags, declared inference capabilities, resource hints, activation policy and network policy. Unknown capability support is not inferred from a model name.

The descriptor is metadata, not a route. A browser model cannot call a Node loopback address, and a Node service cannot attach itself to a browser WebGPU worker. The current authenticated Node companion and the browser Model Centre remain separate execution endpoints, databases and assignment stores.

## Browser-device runtime

Entity Core and browser Agent OS share one page-level `BrowserModelKernel`. The kernel creates one WebLLM inference worker, serializes requests, and keeps role instructions, memories, tasks and execution history separate.

The approved browser catalogue currently contains four variants:

- `Llama-3.2-1B-Instruct-q4f16_1-MLC`
- `Llama-3.2-1B-Instruct-q4f32_1-MLC`
- `SmolLM2-360M-Instruct-q4f16_1-MLC`
- `SmolLM2-360M-Instruct-q4f32_1-MLC`

The browser checks HTTPS, IndexedDB, Web Workers, WebGPU and shader-f16 support before recommending a compatible quantization. The user must explicitly load a model. Model files are downloaded into browser-managed cache on first load; inference then runs locally in the browser. The normalized descriptor reports that model registration is durable but does not persist a stale "currently loaded" runtime flag.

The browser adapter currently declares chat, streaming and JSON-object output. Tool calling, vision and embeddings are not enabled.

## Node-local runtime

The separate Node Agent OS Model Centre supports two local provider adapters:

- Ollama via `http://127.0.0.1:11434`
- llama.cpp via `http://127.0.0.1:8080`

Both origins are validated as HTTP loopback addresses before requests are made. The Node catalogue is available through the authenticated `GET /models/catalog` endpoint. Existing model inventory, assignment, benchmark and inference routes remain available for compatibility.

The normalized Node descriptors declare non-streaming chat and schema-constrained JSON output. Tool calling, vision and embeddings are not enabled by these adapters. The model registry's installed state does not imply that a model is currently resident in memory, so the normalized `loaded` field remains false unless a runtime can verify that fact.

Node loopback means the Node host itself. It does not mean the user's Android phone, and it is not exposed as a public remote model endpoint.

## Security and operating policy

- No hosted or paid model provider is enabled by this contract.
- No API key or bearer token is placed in browser code or a model descriptor.
- No cloud fallback occurs when a local runtime is unavailable.
- Browser model downloads happen only after explicit user activation.
- The Node companion only accepts loopback runtime origins.
- No tool-calling capability is advertised by these model adapters.
- Agent assignments and inference permissions remain governed by each runtime's existing Core and account boundaries.

A provider-neutral descriptor is the first integration layer, not proof of shared access. A future authenticated broker would need explicit account binding, transport security, device pairing, per-agent authorization, audit history, cancellation and offline behavior before a browser or APK could request inference from the Node host.

## Verification limits

A successful local model benchmark measures the tested structured-response and instruction-boundary checks only. It does not establish factual accuracy, finance reasoning quality, forecast calibration, investment performance or safe tool execution. Android WebGPU support and physical-device runtime behavior must be verified on the target device before recommending a particular browser model.
