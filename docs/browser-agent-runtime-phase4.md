# Browser Agent Runtime — Phase 4

Status: implemented and verified on the isolated preview. GitHub CI, browser acceptance, Render build and built-server smoke checks passed. Physical Android WebGPU inference remains device-specific and unverified.

## Two separate systems, one shared model kernel

Entity Core and the six-identity Agent OS remain distinct application systems:

- Entity Core keeps its own objective loop, IndexedDB database, state, memory and execution history.
- Agent OS keeps six identities, missions, task queues, evidence/calculation ledger, run ledger, checkpoints, private memories, skills, workspaces, tool permissions and veto records. Evolution Agent is a separate governed meta-review role, not an ordinary queued task executor.
- Both use one page-level Browser Model Kernel instance. Agent OS receives the kernel through dependency injection; it does not create a second WebLLM engine or duplicate model download.
- The kernel serializes inference. Local tool and storage work remain role-scoped, while model decoding is queued one request at a time.
- Cross-system messages and user-published knowledge pass only through the separately persisted coordination bridge. Private memories remain private.

## Specialist execution

The user selects a mission and clicks Run next task on one specialist. A browser Worker atomically claims at most one queued task for that specialist and mission, creates a run record and a bounded lease. The page runtime loads that agent's private role context, allowed tool, inputs, evidence, calculations and prior records. It runs the fixed allowlisted local tool and then sends bounded context to the shared model.

Output is parsed as one JSON object, bounded and checked against the current mission's evidence/calculation identifiers. The output artifact is hashed and persisted with a checkpoint, run record, trace event and private memory. Failed, malformed or unsupported outputs fail closed.

## Five operational roles plus Evolution Agent

- Data Scout reviews only source excerpts supplied by the user. It does not perform a remote search or external API request.
- Quant Strategist runs deterministic allowlisted calculations against supplied inputs.
- Risk Auditor reviews one completed specialist task and independently recomputes hashes/calculations. Critical integrity failures create an open critical veto.
- UX Intelligence reviews only user-supplied first-party UX observations; it does not inspect arbitrary browser DOM or private customer data.
- Commander creates a mission plan preview. It does not automatically enqueue specialist tasks.
- Evolution Agent reviews completed/failed mission records through the dedicated learning workflow, proposes at most three evidence-linked process improvements, stores a private review note and remains unable to execute normal tasks or call tools. Risk Auditor independently reviews proposals; Commander alone approves doctrine.

## Boundaries

No Termux, local companion, Ollama endpoint, cloud inference API, shell or arbitrary code execution, broker connection, live/paper trade, credential change, automatic worker, cron job or production deployment is enabled.

## Verification

Source tests cover fixed role-to-tool mappings, task input validation, structured outputs, mission scoping, permission enforcement, private memory, artifact hashing and independent verification. Hosted preview and physical Android acceptance remain separate. The approved 360M model is a connectivity/runtime starter, not a finance-grade model.
