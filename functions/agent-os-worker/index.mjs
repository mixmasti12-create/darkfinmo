import { attachDatabasePool } from "@neon/functions";
import { parseTriggerDelivery } from "@neon/functions/triggers";
import { Pool } from "pg";
import { createPersistentAgentOSWorker } from "../../agent-os/persistent-worker.mjs";

const handler = createPersistentAgentOSWorker({
  parseTriggerDelivery,
  logger: console,
  createPool(connectionString) {
    const pool = new Pool({
      connectionString,
      max: 1,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 10_000,
      statement_timeout: 8_000,
      query_timeout: 10_000,
      application_name: "darkfinmo-agent-os-worker",
      allowExitOnIdle: true,
    });
    attachDatabasePool(pool);
    return pool;
  },
});

export default {
  async fetch(request) {
    return handler(request, process.env);
  },
};
