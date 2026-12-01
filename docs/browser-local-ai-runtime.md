# Browser-local AI and Agent OS runtime

## Architecture

DarkFinMo uses one page-owned WebLLM worker and one shared browser model kernel for both Entity Core and the five-agent Agent OS. The model weights are downloaded and cached locally in the browser profile when the user explicitly loads the model.

The two systems remain separate:
- Entity Core keeps its own goals, observations, research leads, hypotheses and Entity Core memory database.
- Agent OS uses a separate IndexedDB database named `darkfinmo-agent-os-browser`, with five agent identities, private workspaces, private memory namespaces, finance-only missions, task queues, messages, role skills and execution traces.
- The shared kernel serializes inference requests and tracks Entity Core and Agent OS request counts separately. Sharing model weights does not merge system prompts, memories, missions or workspaces.

The browser worker is owned by the open page. It is not a persistent Android service and does not continue running after the page is closed or suspended.

## Models and device selection

The runtime checks HTTPS, IndexedDB, Web Workers and a WebGPU adapter. It selects one of the two approved 360M variants:
- `SmolLM2-360M-Instruct-q4f16_1-MLC` when the adapter exposes `shader-f16` (about 376 MB estimated VRAM).
- `SmolLM2-360M-Instruct-q4f32_1-MLC` when `shader-f16` is not exposed (about 580 MB estimated VRAM).

The estimates are model-catalog estimates, not a guarantee that a device has sufficient free memory. A successful adapter probe does not prove that model weights will load or inference will complete. The selected model is also probed through the page and diagnostic worker without downloading the full weight shard.

The starter is a small runtime/connectivity model, not a finance-grade forecaster, validated strategy model or proof of financial accuracy. Model download and inference speed vary by device.

## Agent workspaces, memory, skills and tools

The browser Agent OS schema is version 2. The migration adds five private workspaces and preserves each agent's existing registered/active/paused status and original creation timestamp while updating its canonical role instructions, objective, permissions and memory policy.

Each agent workspace has:
- Role-specific operating instructions and active vs planned permissions.
- Private workspace notes and private memory.
- A curated skill catalogue. Skills describe capabilities and acceptance rules; they are registered but not executable.
- A role-filtered tool catalogue. Tools are catalogue-only and marked non-executable until the governed runtime phase.

Memory retrieval requires an explicit agent ID. Search results are restricted to that agent's private namespace. Memory entries can link only to evidence IDs present in the Agent OS evidence ledger and task IDs owned by the selected agent. Workspace entries may optionally link to a mission already stored in the same browser database.

The five agent identities do not execute tasks, invoke tools, run Round Table debates or schedule background work in this phase. Those capabilities remain behind the later governed runtime and commissioning phases.

## First use

1. Open DarkFinMo Preview over HTTPS.
2. Open Entity Core or Mission Control and check the device's browser capabilities.
3. In Mission Control, open Model Centre and select **Load shared starter model**, or use Entity Core's browser model control. Both controls use the same shared engine.
4. Keep the page open while the model is loaded and used. The browser may ask to retain site storage; approval is not guaranteed.
5. Open **Agent Workspaces** to inspect each role, add private memory or save workspace notes. Saving these records does not start inference or agent task execution.

## Data and network

The WebLLM runtime is bundled from the pinned `@mlc-ai/web-llm` package version `0.2.89`. The model weights and model metadata are fetched from their published repositories when the user explicitly loads the selected model. First load requires internet access.

Prompts and inference requests for the shared model are processed by the local worker; they are not sent to a hosted AI model API. Existing allowlisted public research is a separate read-only task and is not local model inference.

Entity Core and Agent OS use separate IndexedDB databases. IndexedDB storage is scoped to the browser profile and can be evicted or cleared by browser or user action. Strict transaction durability is requested for Agent OS user-authored records where supported; older browsers fall back to their default durability behavior.

## Boundaries

- This is not a background Android service. Model inference is active only while the page remains open and scheduled worker execution is disabled.
- The feature does not install software, execute shell commands, access arbitrary phone folders, access secrets or silently grant permissions.
- Browser model compatibility depends on the actual phone, Android version, browser version, GPU and driver.
- A built-server smoke test verifies the deployed worker bundle and response security policy; it does not test model loading or inference on a physical handset.
- The starter model does not establish financial forecasting quality, market-data accuracy, trading profitability or scientific validity.
- There is no silent paid/cloud fallback.

## Verification

Automated tests cover role profiles, IndexedDB schema migration declarations, private memory scoping, evidence/task reference checks, workspace persistence routes, skill/tool catalogue boundaries and phase-gated execution controls. Browser model parsing tests use a simulated inference port. They do not test actual WebGPU inference, model download or the user's handset. Physical Android acceptance remains outstanding.
