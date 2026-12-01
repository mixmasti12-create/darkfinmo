# Browser Coordination Kernel — Phase 3

Status: implemented and included in the preview source snapshot. GitHub CI and full preview acceptance passed; cross-tab browser-specific behavior is covered by automated tests.

Status: implemented on the isolated feature branch. The coordination bus links Entity Core and the five-agent Agent OS without merging their databases, objectives or private memories.

## Architecture

- A dedicated browser Worker owns the coordination API and performs IndexedDB operations away from the React UI.
- The independent database is `darkfinmo-coordination-bus`; it stores only cross-system messages and knowledge that the user explicitly publishes.
- BroadcastChannel sends small change notifications to other open DarkFinMo browsing contexts in the same origin/storage partition. IndexedDB remains the source of truth.
- If BroadcastChannel is unavailable, each panel remains usable by explicit refresh.
- Entity Core, Agent OS and the coordination bridge keep separate persistence namespaces. Entity Core and Agent OS share only the page-level model kernel for inference; inference is serialized to conserve phone resources.

## Message and knowledge boundaries

Entity Core may send a message to one registered Agent OS identity, and an Agent OS identity may send a message to Entity Core. Same-system messages remain in their original private bus or workflow. Message receipt is a handoff, not a completed agent task or automatic response.

Only content explicitly published by the user enters the shared knowledge board. Published entries remain unverified until independently checked. Private agent memories and Entity Core state are not copied to the board.

## Safety and limitations

No network service, local companion, API token, cloud AI endpoint, broker, trade execution, shell tool, scheduled task or production deployment is started by the coordination bridge. Storage is browser-profile and origin scoped; it is not automatically synced across devices.

## Verification

Automated tests cover message validation, persistence, publication state, separation of private memories, Worker messaging, BroadcastChannel notifications and fallback refresh behavior. Preview verification remains a separate release gate.
