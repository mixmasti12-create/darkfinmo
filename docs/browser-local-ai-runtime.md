# Browser-local AI runtime

## Goal

DarkFinMo has a browser-only local inference route for its experimental Entity Core. It uses a dedicated Web Worker and WebGPU through the WebLLM runtime. It does not require Termux or Ollama when the browser/device supports WebGPU.

This is an incremental browser-runtime path for the Entity Core. The five-agent Mission Control and its persistent SQLite Agent OS still use the optional local companion until that separate subsystem is ported to browser storage and browser execution.

## First use

1. Open DarkFinMo over HTTPS.
2. Open Entity Core and select Check this device.
3. If the browser exposes IndexedDB, a worker and a compatible WebGPU adapter exposing the shader-f16 feature, select Download and load starter model.
4. The browser may be asked to retain local storage. Approval is not guaranteed.
5. Keep the page open while the model is in use. The worker terminates when the page is closed.

The starter is SmolLM2-360M-Instruct-q4f16_1-MLC. It is a small connectivity/runtime model only, not a finance-grade forecaster or a validated strategy model. Model download and cache size are browser-managed and can vary. Device compatibility and available memory must be tested on each phone.

## Data and network

The Entity Core continues to store goals, observations, research leads and hypotheses in its existing browser IndexedDB store. WebLLM model artifacts use IndexedDB caching. Browser quotas are approximate and browser data can be evicted or cleared.

The WebLLM JavaScript runtime is loaded from the pinned esm.run package version 0.2.89. Model weights and compiled model libraries are fetched from their published public repositories when the user explicitly loads the starter. First load requires internet access.

Prompts and inference responses for this adapter are processed in the local worker and are not sent to DarkFinMo's server or a hosted AI API. Existing allowed public-research tasks may separately call DarkFinMo's read-only research endpoint; that is not local model inference.

The browser model has no tools. Proposals are parsed and checked against the same restricted objective actions. Hypothesis citations are filtered against eligible stored evidence IDs. Invalid output is rejected and the existing deterministic fallback remains available.

## Boundaries

- This is not a background Android service. Inference is active only while the page is open.
- The feature does not install software, execute shell commands, access arbitrary phone folders, or silently enable permissions.
- WebGPU, worker and model compatibility depend on the actual phone, Android version, browser version and GPU driver.
- A compatible adapter probe does not prove that the model will fit in memory or complete inference.
- The starter model does not establish financial forecasting quality, market-data accuracy, trading profitability or scientific validity.
- If browser inference is unavailable, users can retain deterministic fallback or use the optional local companion. There is no silent paid/cloud fallback.

## Verification

Unit tests exercise proposal parsing, allowed actions and evidence-ID filtering using a simulated inference port. They do not test actual WebGPU inference, model download or the user's handset. Physical Android acceptance remains outstanding.
