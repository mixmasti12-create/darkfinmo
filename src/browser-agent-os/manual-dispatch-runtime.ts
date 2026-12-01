import { runBrowserAgentTask, type AgentExecutionResult, type AgentOSApi, type RuntimeModelKernel } from "./execution-runtime";

const SPECIALISTS = ["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"] as const;
type SpecialistId = typeof SPECIALISTS[number];

export interface ManualCycleResult {
  tickId: string;
  missionId: string;
  maxTasksPerCycle: number;
  attempts: number;
  summary: string;
  completed: number;
  failed: number;
  nextAgentIndex: number;
  executionMode: "browser-foreground-manual";
  automaticExecution: false;
  results: Array<{
    agentId: SpecialistId;
    status: string;
    taskId: string | null;
    runId: string | null;
    summary: string | null;
    error: string | null;
  }>;
}

export async function runManualDispatchCycle(
  api: AgentOSApi,
  kernel: RuntimeModelKernel,
  missionIdInput: string,
  maxTasksInput = 4,
  onStage?: (stage: string) => void,
): Promise<ManualCycleResult> {
  const missionId = missionIdInput.trim();
  if (!missionId || missionId.length > 100) throw new Error("Select one finance mission before starting a manual dispatch cycle.");
  if (!Number.isInteger(maxTasksInput) || maxTasksInput < 1 || maxTasksInput > 4) throw new Error("Choose one through four specialist attempts for this manual cycle.");
  const maxTasks = maxTasksInput;
  const status = kernel.getStatus();
  if (!status.loaded || !status.modelId) throw new Error("Load the shared browser model before starting a manual dispatch cycle.");
  const worker = await api<{ history?: Array<{ nextAgentIndex?: number }> }>("/worker/status");
  const lastTick = Array.isArray(worker.history) ? worker.history[0] : undefined;
  const startIndex = Number.isInteger(lastTick?.nextAgentIndex)
    ? Math.max(0, Math.min(3, Number(lastTick?.nextAgentIndex)))
    : 0;
  const results: ManualCycleResult["results"] = [];
  for (let attempt = 0; attempt < maxTasks; attempt += 1) {
    const agentId = SPECIALISTS[(startIndex + attempt) % SPECIALISTS.length];
    onStage?.("Manual cycle " + (attempt + 1) + " of " + maxTasks + " · " + agentId);
    let result: AgentExecutionResult;
    try {
      result = await runBrowserAgentTask(api, kernel, agentId, onStage, missionId);
    } catch (error) {
      result = { status: "failed" as const, agentId, error: error instanceof Error ? error.message : "Agent run failed." };
    }
    results.push({
      agentId,
      status: result.status,
      taskId: result.taskId ?? null,
      runId: result.runId ?? null,
      summary: result.summary?.slice(0, 300) ?? null,
      error: result.error?.slice(0, 300) ?? null,
    });
  }
  const nextAgentIndex = (startIndex + maxTasks) % SPECIALISTS.length;
  const record = await api<ManualCycleResult>("/worker/manual-cycle-record", "POST", {
    missionId,
    maxTasksPerCycle: maxTasks,
    nextAgentIndex,
    results,
  });
  return record;
}
