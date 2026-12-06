import {
  appendEntityAgentMemories,
  createInitialEntityState,
  finishEntityAgentToolInvocation,
  getEntityAgentCheckpoint,
  getEntityAgentWorkspace,
  recordEntityAgentCheckpoint,
  recordEntityAgentWorkspaceArtifacts,
  retrieveEntityAgentMemories,
  startEntityAgentToolInvocation,
} from "./autonomous-entity-core.ts";

/**
 * Hash the exact input/output envelope without persisting either payload.
 * Hashing fails closed so a successful capability cannot exist without its
 * matching metadata record.
 */
async function hashJson(value, field) {
  let encoded;
  try { encoded = JSON.stringify(value); } catch {
    throw new Error("Entity agent " + field + " must be serialisable JSON.");
  }
  if (typeof encoded !== "string" || new TextEncoder().encode(encoded).byteLength > 1_000_000) {
    throw new Error("Entity agent " + field + " exceeds the 1 MB hashing limit.");
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") {
    throw new Error("Web Crypto SHA-256 is unavailable; the capability was not invoked.");
  }
  const digest = new Uint8Array(await subtle.digest("SHA-256", new TextEncoder().encode(encoded)));
  return "sha256:" + Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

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
      async load({ agentId, taskId, traceId, executionRunId, stepId }) {
        const state = await readConsistentState();
        const checkpoint = getEntityAgentCheckpoint(state, agentId, taskId, traceId, executionRunId, stepId);
        return checkpoint ? JSON.parse(JSON.stringify(checkpoint)) : null;
      },
      async save(input) {
        const timestamp = typeof input.recordedAt === "string" ? new Date(input.recordedAt) : now();
        if (!Number.isFinite(timestamp.getTime())) {
          throw new Error("Entity agent checkpoint timestamp is invalid.");
        }
        const next = await updateState((state) => recordEntityAgentCheckpoint(state, {
          agentId: input.agentId,
          taskId: input.taskId,
          traceId: input.traceId,
          executionRunId: input.executionRunId,
          stepId: input.stepId,
          phase: input.phase,
          state: input.state,
          recordedAt: timestamp.toISOString(),
        }, timestamp, makeId));
        const checkpoint = getEntityAgentCheckpoint(
          next, input.agentId, input.taskId, input.traceId, input.executionRunId, input.stepId,
        );
        return checkpoint ? JSON.parse(JSON.stringify(checkpoint)) : null;
      },
    }),
    toolInvocations: Object.freeze({
      async start(input) {
        const inputHash = await hashJson(input.payload, "tool invocation input");
        const invocationId = makeId("agent-tool-invocation");
        const next = await updateState((state) => startEntityAgentToolInvocation(state, {
          invocationId,
          agentId: input.agentId,
          taskId: input.taskId,
          traceId: input.traceId,
          executionRunId: input.executionRunId,
          stepId: input.stepId,
          toolId: input.toolId,
          executorId: input.executorId,
          permissionKeys: input.permissionKeys,
          attempt: input.attempt,
          inputHash,
        }, now()));
        const record = (next.agentToolInvocations ?? []).find((item) => item.invocationId === invocationId);
        if (!record) throw new Error("Entity Core did not persist the tool invocation start record.");
        return JSON.parse(JSON.stringify(record));
      },
      async finish(input) {
        const outputHash = input.status === "succeeded"
          ? await hashJson(input.output, "tool invocation output")
          : null;
        return updateState((state) => finishEntityAgentToolInvocation(state, {
          invocationId: input.invocationId,
          agentId: input.agentId,
          taskId: input.taskId,
          traceId: input.traceId,
          executionRunId: input.executionRunId,
          status: input.status,
          outputHash,
          errorCode: input.errorCode,
        }, now()));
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
