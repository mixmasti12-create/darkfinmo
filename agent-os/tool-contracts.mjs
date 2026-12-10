const ALLOWED_SCHEMA_KEYS = new Set([
  "type", "properties", "required", "items", "enum", "additionalProperties",
  "minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum",
  "description",
]);
const ALLOWED_TYPES = new Set(["object", "array", "string", "number", "integer", "boolean"]);

function fail(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function schemaError(message) {
  return fail("invalid_tool_schema", message);
}

function validateSchemaNode(schema, path = "$", depth = 0) {
  if (depth > 12) throw schemaError("Tool input schema exceeds the maximum nesting depth.");
  if (!isPlainObject(schema)) throw schemaError(path + " must be a JSON Schema object.");
  for (const key of Object.keys(schema)) {
    if (!ALLOWED_SCHEMA_KEYS.has(key)) throw schemaError(path + " uses unsupported schema keyword " + key + ".");
  }
  if (!ALLOWED_TYPES.has(schema.type)) throw schemaError(path + ".type must be one of the supported JSON types.");
  if (schema.enum !== undefined && (!Array.isArray(schema.enum) || schema.enum.length < 1 || schema.enum.length > 100)) {
    throw schemaError(path + ".enum must contain between one and 100 values.");
  }
  for (const key of ["minLength", "maxLength", "minItems", "maxItems"]) {
    if (schema[key] !== undefined && (!Number.isSafeInteger(schema[key]) || schema[key] < 0 || schema[key] > 100_000)) {
      throw schemaError(path + "." + key + " must be a non-negative safe integer no greater than 100000.");
    }
  }
  for (const key of ["minimum", "maximum"]) {
    if (schema[key] !== undefined && (typeof schema[key] !== "number" || !Number.isFinite(schema[key]))) {
      throw schemaError(path + "." + key + " must be a finite number.");
    }
  }
  if (schema.minimum !== undefined && schema.maximum !== undefined && schema.minimum > schema.maximum) {
    throw schemaError(path + " minimum cannot exceed maximum.");
  }
  if (schema.minLength !== undefined && schema.maxLength !== undefined && schema.minLength > schema.maxLength) {
    throw schemaError(path + " minLength cannot exceed maxLength.");
  }
  if (schema.minItems !== undefined && schema.maxItems !== undefined && schema.minItems > schema.maxItems) {
    throw schemaError(path + " minItems cannot exceed maxItems.");
  }
  if (schema.type === "object") {
    const properties = schema.properties ?? {};
    if (!isPlainObject(properties)) throw schemaError(path + ".properties must be an object.");
    for (const [name, child] of Object.entries(properties)) {
      if (!name || name.length > 120) throw schemaError(path + ".properties contains an invalid property name.");
      validateSchemaNode(child, path + ".properties." + name, depth + 1);
    }
    if (schema.required !== undefined &&
        (!Array.isArray(schema.required) || schema.required.some(name => typeof name !== "string" || !Object.hasOwn(properties, name)))) {
      throw schemaError(path + ".required must contain only declared property names.");
    }
    if (schema.additionalProperties !== undefined &&
        typeof schema.additionalProperties !== "boolean" && !isPlainObject(schema.additionalProperties)) {
      throw schemaError(path + ".additionalProperties must be a boolean or a schema.");
    }
    if (isPlainObject(schema.additionalProperties)) {
      validateSchemaNode(schema.additionalProperties, path + ".additionalProperties", depth + 1);
    }
  } else if (schema.type === "array") {
    if (schema.items === undefined) throw schemaError(path + ".items is required for array schemas.");
    validateSchemaNode(schema.items, path + ".items", depth + 1);
  } else {
    if (schema.properties !== undefined || schema.required !== undefined || schema.items !== undefined || schema.additionalProperties !== undefined) {
      throw schemaError(path + " has object/array keywords for a scalar type.");
    }
  }
  return schema;
}

export function validateToolSchema(schema) {
  if (!isPlainObject(schema) || schema.type !== "object") {
    throw schemaError("Tool input schema root must be a JSON object schema.");
  }
  validateSchemaNode(schema);
  const encoded = JSON.stringify(schema);
  if (Buffer.byteLength(encoded, "utf8") > 12_000) throw schemaError("Tool input schema exceeds 12 KiB.");
  return schema;
}

function typeMatches(value, type) {
  if (type === "object") return isPlainObject(value);
  if (type === "array") return Array.isArray(value);
  if (type === "string") return typeof value === "string";
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "integer") return Number.isSafeInteger(value);
  if (type === "boolean") return typeof value === "boolean";
  return false;
}

function validateValue(value, schema, path, depth = 0) {
  if (depth > 12) throw fail("invalid_tool_input", path + " exceeds the maximum input nesting depth.", 400);
  if (!typeMatches(value, schema.type)) {
    throw fail("invalid_tool_input", path + " must be " + schema.type + ".", 400);
  }
  if (schema.enum && !schema.enum.some(candidate => Object.is(candidate, value))) {
    throw fail("invalid_tool_input", path + " must match one of the permitted values.", 400);
  }
  if (schema.type === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      throw fail("invalid_tool_input", path + " is shorter than the permitted minimum.", 400);
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      throw fail("invalid_tool_input", path + " exceeds the permitted maximum length.", 400);
    }
  } else if (schema.type === "number" || schema.type === "integer") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      throw fail("invalid_tool_input", path + " is below the permitted minimum.", 400);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      throw fail("invalid_tool_input", path + " exceeds the permitted maximum.", 400);
    }
  } else if (schema.type === "array") {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      throw fail("invalid_tool_input", path + " contains fewer than the permitted number of items.", 400);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      throw fail("invalid_tool_input", path + " contains more than the permitted number of items.", 400);
    }
    value.forEach((item, index) => validateValue(item, schema.items, path + "[" + index + "]", depth + 1));
  } else if (schema.type === "object") {
    const properties = schema.properties ?? {};
    for (const key of schema.required ?? []) {
      if (!Object.hasOwn(value, key)) throw fail("invalid_tool_input", path + "." + key + " is required.", 400);
    }
    for (const [key, item] of Object.entries(value)) {
      if (Object.hasOwn(properties, key)) {
        validateValue(item, properties[key], path + "." + key, depth + 1);
      } else if (schema.additionalProperties === true) {
        continue;
      } else if (isPlainObject(schema.additionalProperties)) {
        validateValue(item, schema.additionalProperties, path + "." + key, depth + 1);
      } else {
        throw fail("invalid_tool_input", path + "." + key + " is not an allowed property.", 400);
      }
    }
  }
}

const string = (maxLength, extra = {}) => ({ type: "string", minLength: 1, maxLength, ...extra });
const number = (minimum, maximum, extra = {}) => ({ type: "number", minimum, maximum, ...extra });
const integer = (minimum, maximum, extra = {}) => ({ type: "integer", minimum, maximum, ...extra });
const object = (properties, required = []) => ({
  type: "object", properties, required, additionalProperties: false,
});

export const BUILTIN_TOOL_SCHEMAS = Object.freeze({
  "commander.mission.inspect": object({ missionId: string(100) }),
  "commander.mission.create": object({
    objective: string(500), priority: integer(1, 5),
  }, ["objective"]),
  "commander.assign.specialist": object({
    agentId: string(80, { enum: ["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"] }),
    missionId: string(100),
    taskType: string(64),
    objective: string(500),
    priority: integer(1, 5),
    taskInput: { type: "object", additionalProperties: true },
  }, ["agentId", "objective"]),
  "agent.task.request": object({
    agentId: string(80, { enum: ["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"] }),
    taskType: string(64),
    objective: string(500),
    priority: integer(1, 5),
    taskInput: { type: "object", additionalProperties: true },
  }, ["agentId", "objective"]),
  "agent.task.children.inspect": object({}),
  "agent.workspace.list": object({ keyPrefix: string(120), limit: integer(1, 20) }),
  "agent.workspace.read": object({ key: string(120) }, ["key"]),
  "agent.workspace.write": object({
    key: string(120),
    expectedVersion: integer(0, 1_000_000),
    value: { type: "object", additionalProperties: true },
  }, ["key", "expectedVersion", "value"]),
  "finance.public_search": object({
    query: string(220),
    limit: integer(1, 5),
    timeRange: string(40),
  }, ["query"]),
  "finance.source_fetch": object({ url: string(1000) }, ["url"]),
  "finance.evidence.record": object({
    factId: string(100), note: string(1200),
  }, ["factId", "note"]),
  "quant.decimal.calculate": object({
    operation: string(40, { enum: ["percent_change", "compound_growth", "loan_payment", "risk_reward"] }),
    fromValue: number(-1e15, 1e15), toValue: number(-1e15, 1e15),
    principal: number(0, 1e15), annualRatePercent: number(-99.9, 1000),
    years: number(0, 100), compoundingPerYear: integer(1, 365),
    months: integer(1, 1200), direction: string(10, { enum: ["long", "short"] }),
    entry: number(Number.MIN_VALUE, 1e15), stopLoss: number(Number.MIN_VALUE, 1e15),
    target: number(Number.MIN_VALUE, 1e15),
  }, ["operation"]),
  "quant.scenario.create": object({
    baseValue: number(0, 1e15), bullChangePercent: number(-100, 1000),
    baseChangePercent: number(-100, 1000), stressChangePercent: number(-100, 1000),
  }, ["baseValue", "bullChangePercent", "baseChangePercent", "stressChangePercent"]),
  "risk.artifact.verify": object({ targetTaskId: string(100) }, ["targetTaskId"]),
  "news.source.triage": object({
    sources: {
      type: "array", minItems: 1, maxItems: 5,
      items: object({
        sourceName: string(120), publisher: string(120), title: string(240),
        claim: string(500), sourceLocation: string(1000), url: string(1000),
        content: string(3500), excerpt: string(3500),
        publicationDate: string(80), eventDate: string(80),
        retrievedAtUtc: string(64), ttlSeconds: integer(60, 86400),
      }),
    },
    newsArticles: {
      type: "array", minItems: 1, maxItems: 5,
      items: object({
        sourceName: string(120), publisher: string(120), title: string(240),
        claim: string(500), sourceLocation: string(1000), url: string(1000),
        content: string(3500), excerpt: string(3500),
        publicationDate: string(80), eventDate: string(80),
        retrievedAtUtc: string(64), ttlSeconds: integer(60, 86400),
      }),
    },
    // UX may reference only its own child Data Scout tasks after a separate
    // Commander-assigned Risk Auditor root review has passed.
    verifiedDataScoutTaskIds: {
      type: "array", minItems: 1, maxItems: 3,
      items: string(100),
    },
  }),
  "ux.observation.review": object({
    // Legacy task families submit bounded owner observations; the new
    // first_party_experience_review handoff submits only observationHash.
    observationHash: string(80),
    observations: {
      type: "array", minItems: 1, maxItems: 5,
      items: object({
        observationId: string(80),
        route: string(180),
        area: string(32, { enum: ["task_clarity", "accessibility", "mobile_layout", "error_recovery", "privacy", "evidence_disclosure", "performance", "navigation", "other"] }),
        description: string(600),
        severity: string(16, { enum: ["low", "medium", "high", "critical"] }),
        viewport: string(32),
        reproductionSteps: string(600),
      }, ["observationId", "route", "area", "description", "severity"]),
    },
  }),
  "ux.telemetry.read": object({ route: string(180) }),
  "ux.feedback.aggregate": object({ route: string(180) }),
});

export function validateToolInput(schema, input) {
  validateToolSchema(schema);
  if (!isPlainObject(input)) throw fail("invalid_tool_input", "Tool input must be a JSON object.", 400);
  validateValue(input, schema, "input");
  return input;
}
