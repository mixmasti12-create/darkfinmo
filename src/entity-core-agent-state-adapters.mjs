import {
  appendEntityAgentMemories,
  createInitialEntityState,
  getEntityAgentCheckpoint,
  getEntityAgentWorkspace,
  recordEntityAgentCheckpoint,
  recordEntityAgentWorkspaceArtifacts,
  retrieveEntityAgentMemories,
} from "./autonomous-entity-core.ts";

/**
 * Bridges the universal agent runtime to the shared browser Entity Core state.
 * Mutations are serialized so parallel agents cannot lose each other's writes.
 */
export function createEntityCoreAgentStateAdapters(options = {}) {
  if (typeof options.loadState !== "function" || typeof options.saveState !== "function") {
    throw new Error("Entity agent state adapters require loadState and saveState functions.");
  }
  const now = options.now ?? (() => new Date());
  const makeId = options.makeId ?? ((prefix) => prefix + "_" + Math.random().toString(36).slice(2));
  let writeQueue = Promise.resolve();

  async function readConsistentState() {
    await writeQueue;
    return (await options.loadState()) ?? createInitialEntityState();
  }

  function updateState(transform) {
    const operation = writeQueue.then(async () => {
      const current = (await options.loadState()) ?? createInitialEntityState();
      const next = transform(current);
      if (next === current) return current;
      const persistence = await options.saveState(next);
      if (persistence && typeof persistence === "object" && persistence.supported === false) {
        throw new Error(typeof persistence.message === "string"
          ? persistence.message
          : "Entity agent state could not be persisted.");
      }
      return next;
    });
    writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  return Object.freeze({
    memory: Object.freeze({
      async read({ agentId, taskId, objective, limit = 6 }) {
        const state = await readConsistentState();
        return retrieveEntityAgentMemories(state, agentId, objective ?? taskId, limit, now())
          .map((item) => JSON.parse(JSON.stringify(item.memory)));
      },
      async append({ agentId, taskId, entries }) {
        if (!Array.isArray(entries) || entries.length > 6) {
          throw new Error("Entity agent memory adapter accepts no more than six records per write.");
        }
        return updateState((state) => appendEntityAgentMemories(
          state,
          agentId,
          entries,
          now().toISOString(),
          makeId,
        ));
      },
    }),
    checkpoints: Object.freeze({
      async load({ agentId, taskId, stepId }) {
        const state = await readConsistentState();
        const checkpoint = getEntityAgentCheckpoint(state, agentId, taskId, stepId);
        return checkpoint ? JSON.parse(JSON.stringify(checkpoint.state)) : null;
      },
      async save(input) {
        const timestamp = typeof input.recordedAt === "string" ? new Date(input.recordedAt) : now();
        if (!Number.isFinite(timestamp.getTime())) {
          throw new Error("Entity agent checkpoint timestamp is invalid.");
        }
        return updateState((state) => recordEntityAgentCheckpoint(state, {
          agentId: input.agentId,
          taskId: input.taskId,
          traceId: input.traceId,
          stepId: input.stepId,
          phase: input.phase,
          state: input.state,
          recordedAt: timestamp.toISOString(),
        }, timestamp));
      },
    }),
    workspaces: Object.freeze({
      async load({ agentId, taskId, traceId }) {
        const state = await readConsistentState();
        const workspace = getEntityAgentWorkspace(state, agentId, taskId, traceId);
        return workspace
          ? JSON.parse(JSON.stringify(workspace))
          : {
            agentId,
            taskId,
            traceId,
            artifacts: [],
            updatedAt: now().toISOString(),
          };
      },
      async append(input) {
        return updateState((state) => recordEntityAgentWorkspaceArtifacts(state, {
          agentId: input.agentId,
          taskId: input.taskId,
          traceId: input.traceId,
          stepId: input.stepId,
          entries: input.entries,
        }, now(), makeId));
      },
    }),
  });
}
