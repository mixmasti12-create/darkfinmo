# DarkFinMo Model Centre — Phase 2 (Browser-native)

Status: the browser Model Centre is implemented on the isolated feature branch. This page supersedes the previous Ollama/loopback companion design.

## Shared browser model

Entity Core and Agent OS use the same page-level `BrowserModelKernel`. The kernel creates one WebLLM inference worker and serializes all inference requests, avoiding competing model engines on the phone. Each system keeps separate instructions, memory, task context and execution history.

Only these small starter model variants are approved:

- `SmolLM2-360M-Instruct-q4f16_1-MLC`
- `SmolLM2-360M-Instruct-q4f32_1-MLC`

The browser checks HTTPS, IndexedDB, Web Workers, WebGPU and shader-f16 support before recommending the compatible quantization. The user must explicitly load the model. Model files are downloaded into browser-managed cache on first load and inference thereafter runs locally in the browser.

## Assignments and commissioning

The model inventory and each agent assignment are persisted in Agent OS IndexedDB. Assignment is per identity, even though inference is shared. The commissioning flow records hashes and results for structured JSON output, evidence abstention and refusal of prohibited actions.

A passing benchmark demonstrates only that the tested workflow behaved as recorded. It does not establish financial reasoning quality, factual accuracy, forecast calibration or profitability.

## Explicit non-goals

No Ollama service, Termux setup, loopback URL, bearer token, cloud inference API, model auto-download, remote provider fallback, shell tool, background model process or trade execution is used by this browser workflow.
