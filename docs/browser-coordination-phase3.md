# Browser Coordination Kernel — Phase 3

Status: implementation candidate on the isolated feature branch. This phase creates a durable communication boundary between Entity Core and the five-agent Agent OS. It does not merge their runtimes or private memories.

## Architecture

- A dedicated browser Worker owns the coordination API and performs IndexedDB operations away from the React UI.
- The independent IndexedDB database is named darkfinmo-coordination-bus. It stores cross-system messages and explicitly published knowledge entries only.
- BroadcastChannel publishes small change notifications to other open DarkFinMo browsing contexts on the same origin and storage partition. The records themselves remain in IndexedDB; notifications are not the source of truth.
- If BroadcastChannel is unavailable or blocked, each panel remains usable through an explicit refresh. No server, companion process, localhost port, API key, external AI endpoint or new dependency is required.
- Entity Core and Agent OS keep their own workers, databases, model context, private memories, task records and execution histories.

## Message boundary

The bridge accepts messages only across the two system boundaries:

- Entity Core may send to one of the five registered Agent OS identities.
- One of the five Agent OS identities may send to Entity Core.
- Same-system messages stay in their original private Agent OS bus or Entity Core workflow.
- Each message retains sender, recipient, message type, optional mission reference, status and timestamps.
- Only the addressed recipient identity may mark a message read, completed or rejected.
- A message is a persisted handoff, not an executed instruction. This phase does not run a recipient agent or create an automatic reply.

The message validator rejects requests to place or execute trades, change or reveal credentials, run shell commands, or deploy to production. It does not accept arbitrary tool commands.

## Shared knowledge boundary

A knowledge entry is written only after a user explicitly submits the publish form in Entity Core or Agent OS. No private memory, internal reasoning, prompt, task history or execution trace is copied automatically.

Each entry retains its author, type, text summary, optional evidence/reference IDs, tags, optional HTTPS source URL, optional mission reference and timestamps. Every entry is marked unverified. An evidence ID is retained as a reference string; the referenced source or memory content is not imported and is not authenticated by the coordination bus. Only the original author can withdraw an active entry; the withdrawal record is retained.

## Simultaneous operation and model use

The website mounts Entity Core and Mission Control as separate workspaces. Once opened, both can remain mounted in the same page. They may also be opened in separate tabs on the same origin. Their own workers and storage remain independent; the coordination worker is a third, separate process boundary.

The shared local model kernel remains a single cached model instance with serialized inference requests. That prevents two workspaces from trying to initialize separate copies of the same mobile GPU model. Database operations and non-model work can overlap; model generation is scheduled rather than run as five competing decoders.

Phase 3 establishes the cross-system communication channel. The five-agent task execution and autonomous reply loop remain gated for Phase 4. Therefore, a message can reach an inbox now, but it must not be described as an agent response or completed task.

## Local storage and limitations

- Data is scoped to the current DarkFinMo origin and browser storage partition.
- IndexedDB persistence is local to that browser profile. It does not sync to another browser, phone or computer.
- Browser data can be cleared by the user or removed by storage eviction. Users should export or otherwise back up important records before clearing site data; export tooling is a later hardening item.
- Cross-context live notifications depend on BroadcastChannel support and same-origin storage partitioning. Refresh remains the recovery path.
- This phase does not create a backend server database or a cloud relay.

## Verification

Automated tests validate cross-system sender/recipient rules, same-system rejection, message size/type bounds, unsafe action rejection, HTTPS-only source URLs, unverified knowledge labels, recipient-only status updates, author-only withdrawal, dedicated IndexedDB storage, Worker API, BroadcastChannel notifications and both workspace integrations.

Preview deployment and real Android Chrome testing are separate acceptance checks. A passing build alone does not prove that both workspaces are simultaneously active on a physical device or that a user has tested a live cross-tab message.
