# DarkFinMo Local Model Commissioning — Phase 8 (Android-first)

Status: the preview supports a **phone-local Android runtime**. You do not need a desktop computer. On Android, Termux runs the local Agent OS companion and the llama.cpp model server; Chrome on the same phone opens the hosted DarkFinMo preview and connects to those loopback services.

This is still local inference: prompts and outputs go to the model process running on the phone, not to a paid inference API. The hosted website does not host the five agents. The phone must remain on and Termux must remain active while agents are running.

## Phone-only setup (no computer)

### 1. Install Termux

Install Termux from one official source:

- [Termux on F-Droid](https://f-droid.org/packages/com.termux/)
- [Official Termux GitHub releases](https://github.com/termux/termux-app/releases)

Do not mix APKs signed by different distribution sources when updating Termux.

### 2. Install the phone runtime

Open Termux and paste:

```bash
pkg update -y && pkg upgrade -y
pkg install -y nodejs-lts llama-cpp git curl
```

The Termux package repository currently provides Node.js LTS and a `llama-cpp` package containing the local inference runtime. DarkFinMo requires Node.js 22.12 or newer and Node's built-in SQLite module. The included installer verifies both before continuing.

The repository includes these phone commands:

- `scripts/termux-install.sh` — install and verify the prerequisites.
- `scripts/termux-download-small-model.sh` — download an optional small GGUF starter model.
- `scripts/termux-phone-start.sh` — start llama.cpp and the loopback Agent OS companion.

### 3. Get the DarkFinMo source onto the phone

In Termux, paste:

```bash
git clone --depth 1 --branch ui/product-redesign-2026-11 https://github.com/mixmasti12-create/darkfinmo.git
cd darkfinmo
bash scripts/termux-install.sh
```

This checks that Node SQLite and `llama-server` are installed. No desktop build tools or Android Studio are needed.

### 4. Download a small local model

For the initial device test, use the Qwen3.5 0.8B Q4_K_M GGUF model (approximately half a gigabyte):

```bash
bash scripts/termux-download-small-model.sh
```

The model file is downloaded from [axteam/Qwen3.5-0.8B-GGUF](https://huggingface.co/axteam/Qwen3.5-0.8B-GGUF). This is a small starter model for verifying the phone runtime and structured-response pipeline. **It is not a finance-grade forecasting model and must not be treated as evidence of trading skill or profitability.**

The model download is explicit. DarkFinMo never silently downloads or changes model weights. Leave enough free storage and memory for the model and its context cache. The launcher defaults to a 4,096-token context; lower it to 2,048 on a memory-constrained phone:

```bash
DARKFINMO_CONTEXT_SIZE=2048 bash scripts/termux-phone-start.sh "$HOME/.darkfinmo/models/Qwen3.5-0.8B-Q4_K_M.gguf"
```

### 5. Start the phone-local agent system

For the normal start:

```bash
bash scripts/termux-phone-start.sh "$HOME/.darkfinmo/models/Qwen3.5-0.8B-Q4_K_M.gguf"
```

The launcher starts:

- llama.cpp on `http://127.0.0.1:8080`
- DarkFinMo's authenticated Agent OS companion on `http://127.0.0.1:4317`
- SQLite WAL storage in `$HOME/.darkfinmo/agent-os.sqlite`

Both services bind to loopback only. The launcher prints a local bearer token. Keep that token private. It also requests a Termux wake lock when the Termux:API helper is available, and releases it when the launcher exits.

Keep the Termux session running. Android battery optimisation or memory pressure may stop background terminal processes; set Termux battery usage to unrestricted, and do not force-stop Termux while using Mission Control.

### 6. Connect from Chrome on the same phone

1. Leave the Termux launcher running.
2. Open [DarkFinMo preview](https://darkfinmo-preview.onrender.com) in Chrome on this same Android phone.
3. Open Mission Control.
4. Enter `http://127.0.0.1:4317` as the companion URL.
5. Paste the local bearer token printed in Termux and connect.
6. Open Model Centre and click **Inspect installed models**.
7. Confirm the local `llama.cpp` model appears, then assign it to Commander, Data Scout, Quant Strategist, Risk Auditor and UX Intelligence.

The five agents can use the same installed model while retaining separate role prompts, private memories, permissions and execution histories. The model server is serialised per model to avoid competing requests on a phone.

## First manual commissioning mission

Keep the local worker disabled during commissioning.

1. Create one narrow finance-only mission.
2. Queue one task each for Data Scout, Quant Strategist, Risk Auditor and UX Intelligence.
3. Run the four specialist tasks manually. Inspect each run record, evidence/calculation IDs, checkpoints and result artifact.
4. Verify the Quant artifact with Risk Auditor. Confirm the task verification status is `passed` and calculation hashes match.
5. Submit a Round Table proposal that references only fresh source fact IDs and calculation IDs. Confirm that the transcript contains exactly two rounds.
6. Run the post-mortem review. Review any doctrine candidate and its Risk Auditor result. Only approve a narrow rule whose references remain fresh and whose scope is appropriate.
7. Confirm any approved rule appears in the intended specialist's private memory.

Do not enable the automatic worker until the manual path has been inspected and accepted.

## Create a redacted commissioning report

After the manual mission, save a redacted report to the phone's local SQLite ledger. Run this in a second Termux session while the launcher session remains active:

```bash
DARKFINMO_AGENT_OS_TOKEN="<token printed by the launcher>" node scripts/commissioning-report.mjs --save
```

To select a particular mission:

```bash
DARKFINMO_AGENT_OS_TOKEN="<local-token>" node scripts/commissioning-report.mjs --mission-id "<mission-id>" --save
```

The command re-inspects the phone-local model server and reads the local Agent OS ledger. It does not queue tasks, run an agent, start a debate, execute a learning review, change worker settings, trade or deploy anything.

The report is written under `.darkfinmo/` by default and saved through the authenticated loopback endpoint when `--save` is used. Its classification is:

- `needs_setup`: the local model server is unavailable, no installed model is visible, or one or more of the five agents lacks an installed-model assignment.
- `ready_for_manual_run`: model setup is ready, but one or more mission, risk, evidence, Round Table or learning checks remains incomplete.
- `workflow_observed`: the report found successful local inference for all five roles, completed specialist tasks, passed Quant risk verification, fresh source evidence, a deterministic calculation, a completed two-round Round Table, an accepted learning/doctrine outcome and a disabled automatic worker.

The report intentionally excludes prompts/responses, source claim text, full source URLs, raw calculation inputs/results, bearer tokens and private database paths. It retains source hosts, evidence IDs/hashes, calculation IDs/hashes, model usage metadata, task/run IDs and review/debate identifiers. A `workflow_observed` result proves the recorded workflow ran; it does not prove that financial claims or forecasts are accurate.

## What the automated end-to-end test proves

The automated test starts a local HTTP server that implements the llama.cpp OpenAI-compatible contract and a test-double model response. It drives the real DarkFinMo Agent OS, SQLite ledger, model gateway, trusted tool adapters, task runtime, risk verifier, Round Table and learning engine.

It verifies code integration and governance behavior. It does **not** prove that the user's particular phone has enough RAM, that the GGUF model will run at an acceptable speed, or that its financial reasoning is accurate. Only a report collected from the actual phone can establish that the local model calls and agent workflow were observed there.

## Safe operating limits

- The local scheduled worker remains disabled by default.
- Do not use real or paper trades during commissioning.
- Do not grant shell, account, secret, trading or production-deployment tools.
- Round Table approval means staging eligibility, not a production release.
- Local model calls stay on loopback. No cloud model fallback is enabled.
- Finance-source search results remain unverified until original records and claims are reviewed; a retrieved official-domain page is not, by itself, proof of a financial claim.
- UX telemetry and customer feedback remain `not_configured` until first-party privacy-safe readers are explicitly integrated.
- The local worker and model process stop when Android terminates Termux. The website may remain online, but local inference will be unavailable until the phone runtime is restarted.

## Commissioning evidence to retain

For a real phone run, retain the Model Centre inspection timestamp and model name, the five model assignments, the mission ID, each specialist run ID, source fact IDs and timestamps, calculation ID and hashes, Risk Auditor verification, Round Table transcript ID and final decision, and any doctrine review/rule IDs. This distinguishes a real phone-local inference run from the automated test fixture.
