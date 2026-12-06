import { loadEntityState, listEntityModelInvocations } from "./autonomous-entity-store";
import { createEntityCoreHandoffProjection } from "./entity-core-handoff-projections.mjs";

const projection = createEntityCoreHandoffProjection({
  loadState: loadEntityState,
  listModelInvocations: listEntityModelInvocations,
});

/**
 * Read-only browser-local handoff snapshot for Entity Core. This is an internal
 * source adapter; it does not publish to another runtime or mutate local state.
 */
export async function listEntityCoreHandoffProjections(input = {}) {
  return projection.project(input);
}
