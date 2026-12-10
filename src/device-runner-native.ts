import { authConfigured, neonClient } from "./auth-client";
import { validateDeviceRunnerEnqueue } from "./device-runner-task-contract.mjs";

export type NativeDeviceRunnerStatus = {
  bridgeAvailable?: boolean;
  sessionStored?: boolean;
  devicePaired?: boolean;
  deviceOwnerMatches?: boolean;
  deviceId?: string | null;
  backgroundExecutionEnabled?: boolean;
  foregroundTaskExecutionEnabled?: boolean;
  runnerRunning?: boolean;
};

type NativeResponse = NativeDeviceRunnerStatus & {
  requestId?: string;
  ok?: boolean;
  message?: string;
  localAgentPaired?: boolean;
  result?: Record<string, unknown>;
};

export type NativeLocalAgentOSAssignment = {
  agentId: string;
  modelName: string | null;
  assignmentRole?: string;
  modelAvailable: boolean;
};

export type NativeLocalAgentOSStatus = {
  paired: boolean;
  connected: boolean;
  provider?: string;
  runtimeName?: string;
  modelCount?: number;
  models?: Array<Record<string, unknown>>;
  assignments?: NativeLocalAgentOSAssignment[];
  error?: string;
};

type NativeMessageEvent = { data: unknown };
type NativeBridge = {
  postMessage(message: string): void;
  addEventListener(type: "message", listener: (event: NativeMessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: NativeMessageEvent) => void): void;
};

declare global {
  interface Window {
    DarkFinMoNative?: NativeBridge;
  }
}

function nativeBridge(): NativeBridge | null {
  if (typeof window === "undefined") return null;
  return window.DarkFinMoNative ?? null;
}

export function isNativeDeviceRunnerAvailable(): boolean {
  return nativeBridge() !== null;
}

async function sendNativeRequest(
  type: string,
  payload: Record<string, unknown> = {},
): Promise<NativeResponse> {
  const bridge = nativeBridge();
  if (!bridge) throw new Error("The DarkFinMo Android companion bridge is not available.");

  const requestId = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "native-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);

  return await new Promise<NativeResponse>((resolve, reject) => {
    let settled = false;
    let timeout: number | null = null;
    const cleanup = () => {
      if (timeout !== null) window.clearTimeout(timeout);
      bridge.removeEventListener("message", onMessage);
    };
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      action();
    };
    const onMessage = (event: NativeMessageEvent) => {
      if (typeof event.data !== "string") return;
      let response: NativeResponse;
      try {
        response = JSON.parse(event.data) as NativeResponse;
      } catch {
        return;
      }
      if (response.requestId !== requestId) return;
      if (response.ok !== true) {
        finish(() => reject(new Error(response.message || "The native device operation failed.")));
        return;
      }
      finish(() => resolve(response));
    };
    timeout = window.setTimeout(() => {
      finish(() => reject(new Error("The Android companion did not respond.")));
    }, type === "runner.complete" || type === "runner.fail" ? 30_000
      : type === "local-agent.create-handoff-mission" || type === "local-agent.dispatch-handoff-task" ? 300_000
        : type === "local-agent.request" && payload.path === "/models/chat" ? 150_000
          : type === "local-agent.request" && payload.path === "/models/recommend" ? 20_000
            : type === "local-agent.request" && typeof payload.path === "string"
              && /^\/missions\/[A-Za-z0-9_-]{1,180}\/handoff$/.test(payload.path) ? 25_000
              : 8_000);

    bridge.addEventListener("message", onMessage);
    try {
      bridge.postMessage(JSON.stringify({ requestId, type, payload }));
    } catch {
      finish(() => reject(new Error("The native device request could not be sent.")));
    }
  });
}

async function currentAccountSession(): Promise<{ accountId: string; accessToken: string }> {
  if (!authConfigured || !neonClient) {
    throw new Error("Account authentication is not configured on this deployment.");
  }
  const result = await neonClient.auth.getSession();
  if (result.error || !result.data?.session || !result.data?.user) {
    throw new Error("Sign in to DarkFinMo before pairing an Android device.");
  }
  const accessToken = result.data.session.token;
  const expiresAt = Math.floor(result.data.session.expiresAt.getTime() / 1000);
  const accountId = result.data.user.id;
  if (typeof accessToken !== "string"
    || accessToken.length === 0
    || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(accessToken)
    || !Number.isFinite(expiresAt)
    || expiresAt <= Math.floor(Date.now() / 1000) + 30
    || typeof accountId !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(accountId)) {
    throw new Error("The active account did not provide a valid, unexpired JWT and account ID. No pairing was created.");
  }
  return { accountId, accessToken };
}

function registrationError(error: unknown): Error {
  const item = error && typeof error === "object" ? error as { code?: unknown; message?: unknown } : {};
  const code = typeof item.code === "string" ? item.code : "";
  const message = typeof item.message === "string" ? item.message : "";
  if (code === "PGRST202" || code === "42883" || /could not find the function|function .* does not exist|schema cache/i.test(message)) {
    return new Error("Android device pairing is not installed on this deployment database yet. No device was paired.");
  }
  return new Error(message
    ? "Device pairing failed: " + message.replace(/[\r\n\u0000-\u001f]/g, " ").slice(0, 180)
    : "Device pairing could not be completed.");
}

export async function getNativeDeviceRunnerStatus(): Promise<NativeDeviceRunnerStatus> {
  let accountId = "";
  if (authConfigured && neonClient) {
    const result = await neonClient.auth.getSession();
    if (!result.error && result.data?.session && result.data?.user) accountId = result.data.user.id;
  }
  return await sendNativeRequest("status.get", accountId ? { accountId } : {});
}

/** Pair Termux's local Agent OS token without ever returning or storing it in web storage. */
export async function pairNativeLocalAgentOS(bearerToken: string): Promise<NativeLocalAgentOSStatus> {
  if (!nativeBridge()) throw new Error("Open DarkFinMo inside the Android companion app to pair Termux.");
  if (!/^[0-9a-f]{64}$/.test(bearerToken)) {
    throw new Error("Paste the 64-character local Agent OS bearer token shown by Termux.");
  }
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
  const response = await sendNativeRequest("local-agent.pair", { accountId, bearerToken });
  if (response.localAgentPaired !== true) throw new Error("The native Android bridge did not confirm the local Agent OS pairing.");
  return await getNativeLocalAgentOSStatus();
}

export async function hasNativeLocalAgentOSPairing(): Promise<boolean> {
  if (!nativeBridge()) return false;
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
  const response = await sendNativeRequest("local-agent.status", { accountId });
  return response.localAgentPaired === true;
}

export async function getNativeLocalAgentOSStatus(): Promise<NativeLocalAgentOSStatus> {
  if (!nativeBridge()) return { paired: false, connected: false };
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
  const response = await sendNativeRequest("local-agent.status", { accountId });
  if (response.localAgentPaired !== true) return { paired: false, connected: false };
  const localStatus = response.result ?? {};
  let inventory: Record<string, unknown> = {};
  let assignments: NativeLocalAgentOSAssignment[] = [];
  let inventoryError: string | undefined;
  try {
    // Inspect the live runtime even when its persisted status has never been
    // initialized; a fresh Termux database intentionally starts disconnected.
    inventory = await requestNativeLocalAgentOS("/models/inspect", "POST", {});
    if (inventory.connected === true) {
      const assignmentResult = await requestNativeLocalAgentOS("/models/assignments", "GET");
      assignments = Array.isArray(assignmentResult.assignments)
        ? assignmentResult.assignments.flatMap((value) => {
            if (!value || typeof value !== "object" || Array.isArray(value)) return [];
            const item = value as Record<string, unknown>;
            if (typeof item.agentId !== "string" || typeof item.modelAvailable !== "boolean") return [];
            return [{
              agentId: item.agentId,
              modelName: typeof item.modelName === "string" ? item.modelName : null,
              assignmentRole: typeof item.assignmentRole === "string" ? item.assignmentRole : undefined,
              modelAvailable: item.modelAvailable,
            }];
          })
        : [];
    } else {
      inventoryError = "The local Agent OS did not confirm a loaded model inventory.";
    }
  } catch (error) {
    inventoryError = error instanceof Error ? error.message : "The local model inventory could not be inspected.";
  }
  return {
    paired: true,
    connected: inventory.connected === true,
    provider: typeof inventory.provider === "string" ? inventory.provider
      : typeof localStatus.provider === "string" ? localStatus.provider : undefined,
    runtimeName: typeof inventory.runtimeName === "string" ? inventory.runtimeName
      : typeof localStatus.runtimeName === "string" ? localStatus.runtimeName : undefined,
    modelCount: typeof inventory.modelCount === "number" ? inventory.modelCount : undefined,
    models: Array.isArray(inventory.models) ? inventory.models as Array<Record<string, unknown>> : undefined,
    assignments,
    error: inventoryError ?? (typeof inventory.error === "string" ? inventory.error
      : typeof localStatus.error === "string" ? localStatus.error : undefined),
  };
}

export async function requestNativeLocalAgentOS(
  path: "/models/status" | "/models/chat" | "/models/inspect" | "/models/assignments" | "/models/assign" | "/models/recommend" | "/performance" | `/missions/${string}/handoff`,
  method: "GET" | "POST" = "GET",
  body?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const isExactMissionHandoffPath = /^\/missions\/[A-Za-z0-9_-]{1,180}\/handoff$/.test(path);
  if (isExactMissionHandoffPath && (method !== "GET" || body !== undefined)) {
    throw new Error("Node mission receipt retrieval is read-only and accepts no request body.");
  }
  if (path === "/performance" && (method !== "GET" || body !== undefined)) {
    throw new Error("Node performance reporting is read-only and accepts no request body.");
  }
  if (!nativeBridge()) throw new Error("The Termux Agent OS bridge is available only inside the Android companion app.");
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
  const response = await sendNativeRequest("local-agent.request", { accountId, path, method, body });
  if (!response.result || typeof response.result !== "object" || Array.isArray(response.result)) {
    throw new Error("The local Agent OS returned an invalid response.");
  }
  return response.result;
}

export async function assignNativeLocalAgentOSModel(
  agentId: string,
  modelName: string,
): Promise<NativeLocalAgentOSAssignment> {
  const allowedAgents = new Set(["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]);
  if (!allowedAgents.has(agentId)) throw new Error("Select one of the registered local Agent OS roles.");
  if (typeof modelName !== "string" || !modelName.trim() || modelName.length > 160) {
    throw new Error("Select an installed local model.");
  }
  const result = await requestNativeLocalAgentOS("/models/assign", "POST", {
    agentId,
    modelName: modelName.trim(),
  });
  const assignment = result && typeof result === "object" ? result as Record<string, unknown> : null;
  if (!assignment || assignment.agentId !== agentId || assignment.modelName !== modelName.trim()
    || assignment.modelAvailable !== true) {
    throw new Error("The local Agent OS did not confirm this model assignment.");
  }
  return {
    agentId,
    modelName: modelName.trim(),
    assignmentRole: typeof assignment.assignmentRole === "string" ? assignment.assignmentRole : undefined,
    modelAvailable: true,
  };
}

export type NativeNodeAgentHandoffMissionResult = {
  approved: boolean;
  cancelled: boolean;
  missionId: string | null;
  reused: boolean;
  targetRuntime: "node-agent-os";
  sourceEntityTaskId: string;
  sourceCoordinationMessageId: string;
  sourceDispatchReceiptId: string;
};

/**
 * Starts a native-only, owner-confirmed Node Agent OS mission handoff.
 * The paired bearer is retrieved and used inside Android; it is never passed to
 * browser storage or the Node mission request payload.
 */
export async function createNativeNodeAgentOSHandoffMission(input: {
  sourceEntityTaskId: string;
  sourceCoordinationMessageId: string;
  sourceDispatchReceiptId: string;
  sourceMessageStatus: "pending" | "read" | "completed";
  expiresAtEpochMs: number;
  objective: string;
  subject: string;
}): Promise<NativeNodeAgentHandoffMissionResult> {
  if (!nativeBridge()) {
    throw new Error("Node Agent OS handoff approval is available only inside the DarkFinMo Android companion.");
  }
  const sourceEntityTaskId = input.sourceEntityTaskId;
  const sourceCoordinationMessageId = input.sourceCoordinationMessageId;
  const sourceDispatchReceiptId = input.sourceDispatchReceiptId;
  const objective = input.objective.trim();
  const subject = input.subject.trim();
  const idPattern = /^[A-Za-z0-9_-]{1,180}$/;
  if (!idPattern.test(sourceEntityTaskId)
    || !idPattern.test(sourceCoordinationMessageId)
    || sourceDispatchReceiptId !== "dispatch_receipt_" + sourceCoordinationMessageId
    || !["pending", "read", "completed"].includes(input.sourceMessageStatus)
    || !Number.isSafeInteger(input.expiresAtEpochMs)
    || input.expiresAtEpochMs <= 0
    || objective.length === 0 || objective.length > 500
    || /[\r\n\u0000-\u001f\u007f]/.test(objective)
    || subject.length === 0 || subject.length > 160
    || /[\r\n\u0000-\u001f\u007f]/.test(subject)) {
    throw new Error("The Node handoff source references or bounded objective are invalid.");
  }
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
  const response = await sendNativeRequest("local-agent.create-handoff-mission", {
    accountId,
    sourceEntityTaskId,
    sourceCoordinationMessageId,
    sourceDispatchReceiptId,
    sourceMessageStatus: input.sourceMessageStatus,
    expiresAtEpochMs: input.expiresAtEpochMs,
    objective,
    subject,
  });
  const result = response.result;
  if (!result || typeof result !== "object"
    || result.targetRuntime !== "node-agent-os"
    || result.sourceEntityTaskId !== sourceEntityTaskId
    || result.sourceCoordinationMessageId !== sourceCoordinationMessageId
    || result.sourceDispatchReceiptId !== sourceDispatchReceiptId
    || typeof result.approved !== "boolean"
    || typeof result.cancelled !== "boolean"
    || typeof result.reused !== "boolean") {
    throw new Error("The Android companion returned an invalid Node handoff confirmation.");
  }
  if (result.cancelled && result.approved === false) {
    return {
      approved: false, cancelled: true, missionId: null, reused: false,
      targetRuntime: "node-agent-os",
      sourceEntityTaskId, sourceCoordinationMessageId, sourceDispatchReceiptId,
    };
  }
  if (result.approved !== true || typeof result.missionId !== "string" || !idPattern.test(result.missionId)) {
    throw new Error("The Android companion did not confirm a persisted Node Agent OS mission.");
  }
  return {
    approved: true,
    cancelled: false,
    missionId: result.missionId,
    reused: result.reused,
    targetRuntime: "node-agent-os",
    sourceEntityTaskId,
    sourceCoordinationMessageId,
    sourceDispatchReceiptId,
  };
}

export type NativeNodeAgentHandoffTaskResult = {
  approved: boolean;
  cancelled: boolean;
  reused: boolean;
  missionId: string;
  taskId: string | null;
  agentId: "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  taskStatus: string | null;
  runStatus: string | null;
  runId: string | null;
  outputHash: string | null;
  errorCode: string | null;
  sourceEntityTaskId: string;
  sourceCoordinationMessageId: string;
  sourceDispatchReceiptId: string;
};

/**
 * Creates or recovers one constrained Node handoff task after a native Android
 * confirmation, then runs only that exact task in the local Node Agent OS.
 * The local bearer never enters browser storage or the JavaScript payload.
 */
export async function dispatchNativeNodeAgentHandoffTask(input: {
  missionId: string;
  sourceEntityTaskId: string;
  sourceCoordinationMessageId: string;
  sourceDispatchReceiptId: string;
  agentId: "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  query?: string;
  targetTaskId?: string;
  observation?: string;
  calculation?: {
    toolId: "quant.decimal.calculate" | "quant.scenario.create";
    toolInput: Record<string, unknown>;
  };
  sourceCandidate?: { candidateId: string; sourceFactId: string };
  subject: string;
}): Promise<NativeNodeAgentHandoffTaskResult> {
  if (!nativeBridge()) {
    throw new Error("Node Agent OS task approval and execution are available only inside the DarkFinMo Android companion.");
  }
  const idPattern = /^[A-Za-z0-9_-]{1,180}$/;
  const query = (input.query ?? "").trim();
  const targetTaskId = (input.targetTaskId ?? "").trim();
  const subject = input.subject.trim();
  const calculation = input.calculation;
  const observation = (input.observation ?? "").trim();
  const calculationJson = calculation ? JSON.stringify(calculation) : "";
  const sourceCandidate = input.sourceCandidate;
  const validSourceCandidate = Boolean(sourceCandidate
    && Object.keys(sourceCandidate).sort().join(",") === "candidateId,sourceFactId"
    && typeof sourceCandidate.candidateId === "string" && /^claim_[a-f0-9]{20}$/.test(sourceCandidate.candidateId)
    && typeof sourceCandidate.sourceFactId === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(sourceCandidate.sourceFactId));
  const sourceBoundScenarioInput = Boolean(calculation?.toolId === "quant.scenario.create"
    && calculation.toolInput && typeof calculation.toolInput === "object" && !Array.isArray(calculation.toolInput)
    && Object.keys(calculation.toolInput).sort().join(",") === "baseChangePercent,bullChangePercent,stressChangePercent");
  const hasUnsafeControls = (value: string) => Array.from(value).some(character => {
    const code = character.charCodeAt(0);
    return code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127;
  });
  const validUxObservation = observation.length >= 20 && observation.length <= 5_000
    && !hasUnsafeControls(observation)
    && !/\b(?:password|passcode|api[\s_-]?key|secret|bearer token|access token|private key|recovery phrase)\b/i.test(observation)
    && !/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(observation)
    && !/\b(?:\+?\d[\d ()-]{8,}\d)\b/.test(observation);
  const validQuantCalculation = Boolean(calculation
    && ["quant.decimal.calculate", "quant.scenario.create"].includes(calculation.toolId)
    && calculation.toolInput && typeof calculation.toolInput === "object"
    && !Array.isArray(calculation.toolInput)
    && calculationJson.length <= 4_096);
  if (!idPattern.test(input.missionId)
    || !idPattern.test(input.sourceEntityTaskId)
    || !idPattern.test(input.sourceCoordinationMessageId)
    || input.sourceDispatchReceiptId !== "dispatch_receipt_" + input.sourceCoordinationMessageId
    || !["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(input.agentId)
    || (input.agentId === "data-scout" && (!query || query.length > 240 || targetTaskId.length > 0 || calculation !== undefined || observation.length > 0))
    || (input.agentId === "risk-auditor" && (!idPattern.test(targetTaskId) || query.length > 0 || calculation !== undefined || observation.length > 0))
    || (input.agentId === "quant-strategist" && (!idPattern.test(targetTaskId) || query.length > 0 || !validQuantCalculation || observation.length > 0
      || (sourceCandidate !== undefined && (!validSourceCandidate || !sourceBoundScenarioInput))))
    || (input.agentId !== "quant-strategist" && sourceCandidate !== undefined)
    || (input.agentId === "ux-intelligence" && (!validUxObservation || query.length > 0 || targetTaskId.length > 0 || calculation !== undefined))
    || subject.length === 0 || subject.length > 160
    || hasUnsafeControls(subject)
    || hasUnsafeControls(query)) {
    throw new Error("The Node specialist task request is invalid or exceeds its bounded fields.");
  }
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
  const response = await sendNativeRequest("local-agent.dispatch-handoff-task", {
    accountId,
    missionId: input.missionId,
    sourceEntityTaskId: input.sourceEntityTaskId,
    sourceCoordinationMessageId: input.sourceCoordinationMessageId,
    sourceDispatchReceiptId: input.sourceDispatchReceiptId,
    agentId: input.agentId,
    ...(input.agentId === "data-scout" ? { query }
      : input.agentId === "quant-strategist" ? {
        targetTaskId, calculation, ...(sourceCandidate ? { sourceCandidate } : {}),
      }
        : input.agentId === "ux-intelligence" ? { observation }
          : { targetTaskId }),
    subject,
  });
  const result = response.result;
  if (!result || typeof result !== "object"
    || result.missionId !== input.missionId
    || result.sourceEntityTaskId !== input.sourceEntityTaskId
    || result.sourceCoordinationMessageId !== input.sourceCoordinationMessageId
    || result.sourceDispatchReceiptId !== input.sourceDispatchReceiptId
    || result.agentId !== input.agentId
    || typeof result.approved !== "boolean"
    || typeof result.cancelled !== "boolean"
    || typeof result.reused !== "boolean"
    || !(result.taskId === null || typeof result.taskId === "string" && idPattern.test(result.taskId))
    || !(result.taskStatus === null || typeof result.taskStatus === "string")
    || !(result.runStatus === null || typeof result.runStatus === "string")
    || !(result.runId === null || typeof result.runId === "string")
    || !(result.outputHash === null || typeof result.outputHash === "string")
    || !(result.errorCode === null || typeof result.errorCode === "string")) {
    throw new Error("The Android companion returned an invalid Node handoff execution result.");
  }
  return {
    approved: result.approved,
    cancelled: result.cancelled,
    reused: result.reused,
    missionId: input.missionId,
    taskId: result.taskId,
    agentId: input.agentId,
    taskStatus: result.taskStatus,
    runStatus: result.runStatus,
    runId: result.runId,
    outputHash: result.outputHash,
    errorCode: result.errorCode,
    sourceEntityTaskId: input.sourceEntityTaskId,
    sourceCoordinationMessageId: input.sourceCoordinationMessageId,
    sourceDispatchReceiptId: input.sourceDispatchReceiptId,
  };
}

export async function clearNativeLocalAgentOSPairing(): Promise<void> {
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
  await sendNativeRequest("local-agent.clear", { accountId });
}

/** Explicit user action: register this Android app installation and move its one-time token directly into Keystore. */
export async function pairNativeDeviceRunner(): Promise<NativeDeviceRunnerStatus> {
  if (!nativeBridge()) throw new Error("Open DarkFinMo inside the Android companion app to pair this device.");
  if (!neonClient) throw new Error("Account authentication is not configured on this deployment.");
  const current = await getNativeDeviceRunnerStatus();
  if (current.devicePaired) {
    throw new Error(current.deviceOwnerMatches
      ? "This Android device is already paired to the signed-in account."
      : "This device is paired to a different account. Sign in to that account and revoke its pairing before switching accounts.");
  }

  const { accountId, accessToken } = await currentAccountSession();
  const deviceId = crypto.randomUUID();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(deviceId)) {
    throw new Error("Secure device identifiers are unavailable in this browser.");
  }

  let registrationAttempted = false;
  try {
    await sendNativeRequest("session.store", { accountId, accessToken });
    registrationAttempted = true;
    const registration = await neonClient.rpc("register_device_runner_device", {
      p_device_id: deviceId,
      p_device_name: "DarkFinMo Android companion",
      p_app_version: "0.1.0",
    });
    if (registration.error) throw registrationError(registration.error);
    const payload = registration.data as { deviceId?: unknown; deviceToken?: unknown; status?: unknown } | null;
    if (!payload || payload.deviceId !== deviceId || payload.status !== "active"
      || typeof payload.deviceToken !== "string" || !/^[0-9a-f]{64}$/.test(payload.deviceToken)) {
      throw new Error("The registration response was incomplete. Device credentials were not retained.");
    }
    await sendNativeRequest("device.store", { accountId, deviceId, deviceToken: payload.deviceToken });
    const verified = await getNativeDeviceRunnerStatus();
    if (verified.devicePaired !== true || verified.deviceOwnerMatches !== true || verified.deviceId !== deviceId) {
      throw new Error("Android Keystore did not confirm the new device pairing. The server registration will be revoked.");
    }
    return verified;
  } catch (error) {
    if (registrationAttempted) {
      try { await neonClient.rpc("revoke_device_runner_device", { p_device_id: deviceId }); } catch { /* Best-effort cleanup after a failed pairing attempt. */ }
    }
    try { await clearNativeDeviceCredentials(); } catch { /* Never expose a partial pairing as successful. */ }
    throw error instanceof Error ? error : new Error("Android device pairing failed.");
  }
}

/** Revocation is performed by the currently signed-in account before the native Keystore entry is erased. */
export async function revokeNativeDeviceRunner(): Promise<void> {
  if (!neonClient) throw new Error("Account authentication is not configured on this deployment.");
  const current = await getNativeDeviceRunnerStatus();
  if (!current.devicePaired || current.deviceOwnerMatches !== true || typeof current.deviceId !== "string") {
    throw new Error("Sign in to the account that owns this Android pairing before revoking it.");
  }
  const response = await neonClient.rpc("revoke_device_runner_device", { p_device_id: current.deviceId });
  if (response.error) throw registrationError(response.error);
  if (response.data !== true) throw new Error("The signed-in account did not confirm device revocation. Local credentials were retained.");
  await clearNativeDeviceCredentials();
}

/** Refresh the native JWT snapshot from the active Neon Auth session while the app is foregrounded. */
export async function refreshNativeDeviceSession(): Promise<void> {
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
}

export type DeviceRunnerTaskType =
  | "research"
  | "repository_inspection"
  | "code_review"
  | "document_processing"
  | "data_processing"
  | "patch_proposal";

export type DeviceRunnerTaskSummary = {
  taskId: string;
  deviceId: string;
  taskType: string;
  objective: string;
  status: string;
  progress: number;
  stage: string;
  createdAt: string;
  expiresAt: string;
};

export async function listNativeDeviceRunnerTasks(): Promise<DeviceRunnerTaskSummary[]> {
  if (!neonClient) throw new Error("Account storage is not configured on this deployment.");
  const status = await getNativeDeviceRunnerStatus();
  if (status.devicePaired !== true || status.deviceOwnerMatches !== true || typeof status.deviceId !== "string") {
    return [];
  }
  const result = await neonClient.rpc("list_device_runner_tasks", {
    p_device_id: status.deviceId,
    p_limit: 50,
    p_before_created_at: null,
    p_before_task_id: null,
  });
  if (result.error) throw registrationError(result.error);
  if (!Array.isArray(result.data)) return [];
  return result.data.slice(0, 50).flatMap((row: unknown) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return [];
    const item = row as Record<string, unknown>;
    if (typeof item.task_id !== "string" || typeof item.device_id !== "string"
      || typeof item.task_type !== "string" || typeof item.objective !== "string"
      || typeof item.status !== "string") return [];
    return [{
      taskId: item.task_id,
      deviceId: item.device_id,
      taskType: item.task_type,
      objective: item.objective,
      status: item.status,
      progress: typeof item.progress === "number" ? item.progress : 0,
      stage: typeof item.stage === "string" ? item.stage : "",
      createdAt: typeof item.created_at === "string" ? item.created_at : "",
      expiresAt: typeof item.expires_at === "string" ? item.expires_at : "",
    }];
  });
}

export async function enqueueNativeDeviceRunnerTask(input: {
  taskType: DeviceRunnerTaskType;
  objective: string;
  context?: Record<string, unknown>;
  entityConversationId?: string | null;
  entityTaskId?: string | null;
}): Promise<{ taskId: string; status: string }> {
  if (!neonClient) throw new Error("Account storage is not configured on this deployment.");
  const nativeStatus = await getNativeDeviceRunnerStatus();
  if (nativeStatus.devicePaired !== true || nativeStatus.deviceOwnerMatches !== true
    || typeof nativeStatus.deviceId !== "string") {
    throw new Error("Pair this Android device to the currently signed-in account before queueing work.");
  }
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
  const task = validateDeviceRunnerEnqueue(input.taskType, input.objective, input.context ?? {});
  const response = await neonClient.rpc("enqueue_device_runner_task", {
    p_device_id: nativeStatus.deviceId,
    p_idempotency_key: crypto.randomUUID(),
    p_task_type: task.taskType,
    p_objective: task.objective,
    p_input_json: task.input,
    p_entity_conversation_id: input.entityConversationId ?? null,
    p_entity_task_id: input.entityTaskId ?? null,
  });
  if (response.error) throw registrationError(response.error);
  const created = response.data as { taskId?: unknown; status?: unknown } | null;
  if (!created || typeof created.taskId !== "string" || typeof created.status !== "string") {
    throw new Error("The candidate database did not return a valid approved task record.");
  }
  await sendNativeRequest("runner.start", { accountId });
  return { taskId: created.taskId, status: created.status };
}

export async function startNativeDeviceRunnerSession(): Promise<void> {
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
  const result = await sendNativeRequest("runner.start", { accountId });
  if (result.runnerRunning !== true) throw new Error("The Android foreground task session did not start.");
}

export async function resumeNativeDeviceRunnerTask(taskId: string): Promise<void> {
  if (!neonClient) throw new Error("Account storage is not configured on this deployment.");
  const current = await getNativeDeviceRunnerStatus();
  if (current.devicePaired !== true || current.deviceOwnerMatches !== true || typeof current.deviceId !== "string") {
    throw new Error("This Android device is not paired to the current account.");
  }
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
  const result = await neonClient.rpc("resume_device_runner_task", {
    p_device_id: current.deviceId,
    p_task_id: taskId,
  });
  if (result.error) throw registrationError(result.error);
  if (result.data !== true) throw new Error("The paused task could not be resumed. It may have expired or been cancelled.");
  const started = await sendNativeRequest("runner.start", { accountId });
  if (started.runnerRunning !== true) throw new Error("The Android foreground task session did not restart.");
}

export async function stopNativeDeviceRunnerSession(): Promise<void> {
  await sendNativeRequest("runner.stop");
}

export async function completeNativeDeviceRunnerTask(
  taskId: string,
  result: Record<string, unknown>,
): Promise<void> {
  await sendNativeRequest("runner.complete", { taskId, result });
}

export async function failNativeDeviceRunnerTask(
  taskId: string,
  failureCode: "task_error" | "output_invalid" = "task_error",
): Promise<void> {
  await sendNativeRequest("runner.fail", { taskId, failureCode });
}

export async function storeCurrentSessionOnDevice(): Promise<void> {
  const { accountId, accessToken } = await currentAccountSession();
  await sendNativeRequest("session.store", { accountId, accessToken });
}

/**
 * Store the one-time token returned by register_device_runner_device().
 * Call only from an explicit device-pairing action after checking the account.
 */
export async function storeDevicePairingOnDevice(
  accountId: string,
  deviceId: string,
  deviceToken: string,
): Promise<void> {
  await sendNativeRequest("device.store", { accountId, deviceId, deviceToken });
}

export async function clearNativeDeviceCredentials(): Promise<void> {
  await sendNativeRequest("credentials.clear");
}

// A confirmed web sign-out clears the native bearer and pairing tokens too.
if (typeof document !== "undefined") {
  document.addEventListener("darkfinmo:account-signed-out", () => {
    if (!nativeBridge()) return;
    void clearNativeDeviceCredentials().catch(() => {
      document.dispatchEvent(new CustomEvent("darkfinmo:native-credential-clear-failed"));
    });
  });
}
