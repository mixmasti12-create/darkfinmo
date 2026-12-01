# DarkFinMo Local Model Commissioning — Phase 8

Status: the local Ollama HTTP integration contract is covered by `agent-os/end-to-end-workflow.test.mjs`. A real device commissioning run still requires a computer with Ollama and at least one model installed.

## What the automated end-to-end test proves

The test starts a local HTTP server that implements the Ollama endpoints used by DarkFinMo:

- `GET /api/tags` returns an installed-model inventory.
- `GET /api/version` returns a local runtime version.
- `POST /api/chat` receives actual structured requests from the Model Centre and returns schema-shaped fixture outputs.

It then drives the real DarkFinMo Agent OS, SQLite ledger, model gateway, trusted tool adapters, task runtime, risk verifier, Round Table and learning engine. It checks that the four specialists run independently, that deterministic calculations produce stored hashes, that Risk Auditor verifies the Quant artifact, that the Round Table is limited to two rounds and staging-only, and that doctrine requires Risk review and Commander approval.

The fixture source is synthetic and the model server is a test double. It does **not** prove that an installed model reasons correctly, that the user's hardware can run a chosen model, that public web sources are reachable, or that current financial data has been verified.

## Run the real local companion

Run these commands on the same computer that will open the DarkFinMo preview in its browser:

```bash
node --version
npm ci
npm run agent-os:start
```

The repository declares Node.js 22.12 or newer. Keep the companion terminal open. On first start it prints a local bearer token; copy it into Mission Control's local companion connection form.

The default companion address is `http://127.0.0.1:4317`. The companion binds to loopback only. Do not expose it on a public interface or change its loopback security boundary.

## Install and assign a local model

1. Install Ollama using its official installer for your operating system.
2. Start the local Ollama service.
3. Select a model that fits the device's available memory and performance. Model size and quantization matter; DarkFinMo does not automatically download a model or choose one based on guessed hardware capacity.
4. In Mission Control → Model Centre, click **Inspect Ollama**.
5. Confirm that the installed model appears in the inventory.
6. Assign an installed model to Commander, Data Scout, Quant Strategist, Risk Auditor and UX Intelligence. A single installed model may be assigned to more than one role; each agent still has separate identity, memory, tool permissions and execution records.
7. Run the Model Centre benchmark. This tests structured-output and bounded-instruction compliance only; it is not a finance-accuracy benchmark.

There is no paid API fallback. If Ollama is unavailable or a model is not assigned, the affected run must remain blocked.

## First manual commissioning mission

Keep the local worker disabled during commissioning.

1. Open the preview website in the browser on the **same computer** that runs Ollama and the Agent OS companion.
2. Connect Mission Control to `http://127.0.0.1:4317` with the printed bearer token.
3. Inspect Model Centre status and confirm all five assignments are available.
4. Create one finance-only mission with a narrow objective.
5. Queue one task each for Data Scout, Quant Strategist, Risk Auditor and UX Intelligence.
6. Run each specialist manually from the Agents section and inspect its run record, tool calls, evidence/calculation IDs, checkpoints and result artifact.
7. Verify the Quant artifact with Risk Auditor. Confirm the Quant task's verification status is `passed` and the stored calculation hashes match.
8. Submit a Round Table proposal that references only fresh source fact IDs and calculation IDs from that mission. Confirm the transcript contains exactly two rounds.
9. Run the post-mortem review. Inspect any doctrine candidate and its Risk Auditor result. Approve only a narrow rule whose references remain fresh and whose scope is appropriate.
10. Confirm the approved rule appears in the selected specialist's private memory. Do not enable the automatic worker until this manual path is understood and accepted.

## Device/browser constraint

`127.0.0.1` always means the device running the browser. If the companion and Ollama run on a desktop computer, open the DarkFinMo website in that desktop's browser. Opening the hosted website on a phone does not make the phone's `127.0.0.1` point to the desktop. This is intentional: the companion accepts loopback connections only and does not expose a remote-control port.

## Safe operating limits

- The local scheduled worker remains disabled by default.
- Do not use real or paper trades during commissioning.
- Do not grant shell, account, secret, trading or production-deployment tools.
- Round Table approval means staging eligibility, not a production release.
- Local model calls stay on loopback. No cloud model fallback is enabled.
- Finance-source search results remain unverified until original records and claims are reviewed; a retrieved official-domain page is not, by itself, proof of a financial claim.
- UX telemetry and customer feedback remain `not_configured` until first-party privacy-safe readers are explicitly integrated.

## Commissioning evidence to retain

For a real-device run, retain the Model Centre inspection timestamp and model name, the five model assignments, the mission ID, each specialist run ID, source fact IDs and timestamps, calculation ID and hashes, Risk Auditor verification, Round Table transcript ID and final decision, and any doctrine review/rule IDs. This is the evidence needed to distinguish a real model-backed run from the automated test fixture.
