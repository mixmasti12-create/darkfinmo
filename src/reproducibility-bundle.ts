import type { AnalysisResult } from "./data-studio.types";
import type { ExperimentRecord, MlResult } from "./ml-workbench.types";
import type { ScientistCouncilRun } from "./scientist-orchestrator";

export interface ReproducibilityCrypto {
  subtle?: {
    digest(algorithm: string, data: BufferSource): Promise<ArrayBuffer>;
  };
}

export interface BundleIntegrity {
  algorithm: "SHA-256";
  datasetFingerprint: string | null;
  bundleFingerprint: string | null;
  datasetFingerprintStatus: "available" | "too-large" | "unavailable";
  canonicalization: "DarkFinmo stable JSON v1" | "DarkFinmo stable JSON v2";
  rawDatasetIncluded: false;
  predictionRowsIncluded: false;
}

export interface ReproducibilityBundle {
  schemaVersion: "darkfinmo.reproducibility.v2";
  generatedAt: string;
  application: {
    name: "DarkFinmo";
    version: "0.4.0";
    executionMode: "browser-local";
  };
  dataset: {
    sourceFileName: string;
    sourceFileSizeBytes: number;
    rowCount: number;
    columns: number;
    delimiter: string;
    hasHeader: boolean;
    headers: string[];
    fingerprint: string | null;
    fingerprintStatus: BundleIntegrity["datasetFingerprintStatus"];
    fingerprintScope: "canonical parsed table: headers, delimiter, header flag and cell values";
  };
  analysis: {
    profile: {
      rowCount: number;
      columnCount: number;
      missingCellCount: number;
      duplicateRowCount: number;
      duplicateHeaderCount: number;
      warnings: string[];
      columns: Array<{
        index: number;
        name: string;
        type: string;
        nonEmptyCount: number;
        missingCount: number;
        invalidCount: number;
        uniqueCount: number;
        isConstant: boolean;
        outlierCount: number;
      }>;
    };
    numericStats: AnalysisResult["stats"]["numericColumns"];
    correlations: AnalysisResult["correlations"];
  };
  experiments: Array<{
    id: number;
    runAt: string;
    sourceFile: string;
    rowCount: number;
    columnCount: number;
    task: MlResult["task"];
    model: string;
    baseline: string;
    config: Record<string, unknown>;
    split: MlResult["split"];
    warnings: string[];
    metrics: unknown;
    baselineMetrics: unknown;
    preprocessing: unknown;
    classes?: string[];
    confusionMatrix?: unknown;
    forecastMethods?: unknown;
    bestForecastMethod?: string;
    bestForecastByHorizon?: unknown;
    forecastHorizon?: number;
    originCount?: number;
    nominalIntervalCoverage?: number;
    minimumIntervalCalibrationSamples?: number;
    intervalCalibrationMethod?: string;
    beatsBaseline?: boolean;
  }>;
  council: null | {
    engine: string;
    version: string;
    mode: string;
    runAt: string;
    status: string;
    researchQuestion: string;
    plan: ScientistCouncilRun["plan"];
    agents: ScientistCouncilRun["agents"];
    auditTrail: ScientistCouncilRun["auditTrail"];
    evidenceRegister: ScientistCouncilRun["evidenceRegister"];
    safeguards: string[];
  };
  provenance: {
    entities: Array<Record<string, unknown>>;
    activities: Array<Record<string, unknown>>;
    agents: Array<Record<string, unknown>>;
  };
  integrity: BundleIntegrity;
  limitations: string[];
}

const MAX_DATASET_FINGERPRINT_BYTES = 20 * 1024 * 1024;

export function stableJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null";
  if (Array.isArray(value)) {
    return "[" + value.map((item) => item === undefined ? "null" : stableJson(item)).join(",") + "]";
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
    return "{" + keys.map((key) => JSON.stringify(key) + ":" + stableJson(record[key])).join(",") + "}";
  }
  return "null";
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(
  value: string,
  cryptoProvider: ReproducibilityCrypto | null | undefined
): Promise<string | null> {
  if (!cryptoProvider?.subtle) return null;
  try {
    const bytes = new TextEncoder().encode(value);
    return hex(await cryptoProvider.subtle.digest("SHA-256", bytes));
  } catch {
    return null;
  }
}

function summarizeExperiment(record: ExperimentRecord): ReproducibilityBundle["experiments"][number] {
  const result = record.result;
  const base = {
    id: record.id,
    runAt: record.runAt,
    sourceFile: record.sourceFile,
    rowCount: record.rowCount,
    columnCount: record.columnCount,
    task: result.task,
    model: result.task === "forecast" ? "Rolling-origin method comparison" : result.model,
    baseline: result.task === "forecast" ? "Naive (last value)" : result.baseline,
    config: result.config,
    split: result.split,
    warnings: result.warnings,
    metrics: result.task === "forecast"
      ? result.methods.map((method) => ({ name: method.name, metrics: method.metrics }))
      : result.metrics,
    baselineMetrics: result.task === "forecast"
      ? result.methods.find((method) => method.name === "Naive (last value)")?.metrics ?? null
      : result.baselineMetrics,
    preprocessing: result.task === "forecast" ? null : result.preprocessing
  };

  if (result.task === "classification") {
    return {
      ...base,
      classes: result.classes,
      confusionMatrix: result.confusionMatrix,
      beatsBaseline: result.beatsBaseline
    };
  }
  if (result.task === "forecast") {
    return {
      ...base,
      forecastMethods: result.methods.map((method) => ({
        name: method.name,
        metrics: method.metrics,
        horizonMetrics: method.horizonMetrics,
        intervalMetrics: Array.isArray(method.intervalMetrics) ? method.intervalMetrics : []
      })),
      bestForecastMethod: result.bestByMae,
      bestForecastByHorizon: result.bestByMaeByHorizon,
      forecastHorizon: result.forecastHorizon,
      originCount: result.originCount,
      nominalIntervalCoverage: result.nominalIntervalCoverage,
      minimumIntervalCalibrationSamples: result.minimumIntervalCalibrationSamples,
      intervalCalibrationMethod: result.intervalCalibrationMethod
    };
  }
  return { ...base, beatsBaseline: result.beatsBaseline };
}

function datasetFingerprintInput(analysis: AnalysisResult) {
  return {
    headers: analysis.dataset.headers,
    delimiter: analysis.dataset.delimiter,
    hasHeader: analysis.dataset.hasHeader,
    rows: analysis.dataset.rows
  };
}

/**
 * Create a portable, versioned audit bundle. Raw table rows are used only in
 * memory to compute a content hash and are never returned in the bundle.
 */
export async function createReproducibilityBundle(
  analysis: AnalysisResult,
  experiments: ExperimentRecord[] = [],
  councilRun: ScientistCouncilRun | null = null,
  cryptoProvider: ReproducibilityCrypto | null =
    typeof globalThis.crypto === "undefined" ? null : globalThis.crypto
): Promise<ReproducibilityBundle> {
  const fingerprintAllowed = Number.isFinite(analysis.fileSize)
    && analysis.fileSize >= 0
    && analysis.fileSize <= MAX_DATASET_FINGERPRINT_BYTES;
  let datasetFingerprint: string | null = null;
  let datasetFingerprintStatus: BundleIntegrity["datasetFingerprintStatus"] = "unavailable";

  if (!fingerprintAllowed) {
    datasetFingerprintStatus = "too-large";
  } else if (cryptoProvider?.subtle) {
    datasetFingerprint = await sha256(stableJson(datasetFingerprintInput(analysis)), cryptoProvider);
    datasetFingerprintStatus = datasetFingerprint ? "available" : "unavailable";
  }

  const generatedAt = new Date().toISOString();
  const safeExperiments = experiments.slice(0, 20).map(summarizeExperiment);
  const council = councilRun ? {
    engine: councilRun.engine,
    version: councilRun.version,
    mode: councilRun.mode,
    runAt: councilRun.runAt,
    status: councilRun.status,
    researchQuestion: councilRun.researchQuestion,
    plan: councilRun.plan,
    agents: councilRun.agents,
    auditTrail: councilRun.auditTrail,
    evidenceRegister: councilRun.evidenceRegister,
    safeguards: councilRun.safeguards
  } : null;

  const payload = {
    schemaVersion: "darkfinmo.reproducibility.v2" as const,
    generatedAt,
    application: {
      name: "DarkFinmo" as const,
      version: "0.4.0" as const,
      executionMode: "browser-local" as const
    },
    dataset: {
      sourceFileName: analysis.fileName,
      sourceFileSizeBytes: analysis.fileSize,
      rowCount: analysis.dataset.rowCount,
      columns: analysis.dataset.columnCount,
      delimiter: analysis.dataset.delimiter === "\t" ? "tab" : analysis.dataset.delimiter,
      hasHeader: analysis.dataset.hasHeader,
      headers: [...analysis.dataset.headers],
      fingerprint: datasetFingerprint,
      fingerprintStatus: datasetFingerprintStatus,
      fingerprintScope: "canonical parsed table: headers, delimiter, header flag and cell values" as const
    },
    analysis: {
      profile: {
        rowCount: analysis.profile.rowCount,
        columnCount: analysis.profile.columnCount,
        missingCellCount: analysis.profile.missingCellCount,
        duplicateRowCount: analysis.profile.duplicateRowCount,
        duplicateHeaderCount: analysis.profile.duplicateHeaderCount,
        warnings: [...analysis.profile.warnings],
        columns: analysis.profile.columns.map((column) => ({
          index: column.index,
          name: column.name,
          type: column.type,
          nonEmptyCount: column.nonEmptyCount,
          missingCount: column.missingCount,
          invalidCount: column.invalidCount,
          uniqueCount: column.uniqueCount,
          isConstant: column.isConstant,
          outlierCount: column.outlierCount
        }))
      },
      numericStats: analysis.stats.numericColumns,
      correlations: analysis.correlations
    },
    experiments: safeExperiments,
    council,
    provenance: {
      entities: [
        {
          id: "dataset:parsed-table",
          type: "Dataset",
          fileName: analysis.fileName,
          fingerprint: datasetFingerprint,
          fingerprintAlgorithm: datasetFingerprint ? "SHA-256" : null
        },
        {
          id: "analysis:profile",
          type: "AnalysisSummary",
          rowCount: analysis.dataset.rowCount,
          columnCount: analysis.dataset.columnCount
        },
        ...safeExperiments.map((experiment) => ({
          id: "experiment:" + experiment.id,
          type: "ExperimentResult",
          task: experiment.task,
          runAt: experiment.runAt
        })),
        ...(councilRun ? [{
          id: "scientist-council:" + councilRun.runAt,
          type: "ScientistCouncilRun",
          status: councilRun.status
        }] : [])
      ],
      activities: [
        {
          id: "activity:data-studio-analysis",
          type: "ProfileAndStatistics",
          used: ["dataset:parsed-table"],
          generated: ["analysis:profile"]
        },
        ...safeExperiments.map((experiment) => ({
          id: "activity:ml-workbench:" + experiment.id,
          type: "ModelEvaluation",
          used: ["dataset:parsed-table"],
          generated: ["experiment:" + experiment.id]
        })),
        ...(councilRun ? [{
          id: "activity:scientist-council:" + councilRun.runAt,
          type: "EvidenceReview",
          used: ["analysis:profile", ...safeExperiments.map((experiment) => "experiment:" + experiment.id)],
          generated: ["scientist-council:" + councilRun.runAt]
        }] : [])
      ],
      agents: [
        { id: "software:darkfinmo", type: "SoftwareAgent", name: "DarkFinmo", version: "0.4.0" },
        { id: "software:data-studio", type: "SoftwareAgent", name: "Data Studio" },
        { id: "software:ml-workbench", type: "SoftwareAgent", name: "ML Workbench" },
        { id: "software:scientist-council", type: "SoftwareAgent", name: "Scientist Council", mode: "deterministic-local" }
      ]
    }
  };

  const limitations = [
    "The parsed dataset rows are hashed in memory but are not included in this bundle.",
    "Per-row model predictions and raw experiment prediction arrays are excluded; only metrics, configurations, split metadata and selected aggregate diagnostics are retained.",
    "The dataset fingerprint identifies the parsed table representation, not the original file byte-for-byte.",
    "A fingerprint detects later changes to the same representation; it does not establish data authenticity, license rights, correctness or scientific validity.",
    "The bundle does not include source code, dependency lockfiles, browser/OS versions or the original CSV. Preserve those separately when exact replay is required.",
    "A missing fingerprint means Web Crypto was unavailable/failed or the source file exceeded the configured 20 MiB hashing limit."
  ];
  const bundleFingerprint = await sha256(stableJson({ ...payload, limitations }), cryptoProvider);
  return {
    ...payload,
    integrity: {
      algorithm: "SHA-256",
      datasetFingerprint,
      bundleFingerprint,
      datasetFingerprintStatus,
      canonicalization: "DarkFinmo stable JSON v2",
      rawDatasetIncluded: false,
      predictionRowsIncluded: false
    },
    limitations
  };
}


export interface BundleVerificationResult {
  status: "verified" | "modified" | "unverifiable" | "invalid";
  bundleHash: "verified" | "mismatch" | "unavailable";
  datasetMatch: "match" | "mismatch" | "not-compared" | "unavailable";
  messages: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Verify the portable bundle's content hash and optionally compare its parsed
 * dataset fingerprint with a dataset currently loaded in this browser.
 * A SHA-256 hash is an integrity check, not a digital signature or proof of truth.
 */
export async function verifyReproducibilityBundle(
  value: unknown,
  currentAnalysis: AnalysisResult | null = null,
  cryptoProvider: ReproducibilityCrypto | null =
    typeof globalThis.crypto === "undefined" ? null : globalThis.crypto
): Promise<BundleVerificationResult> {
  const invalid = (message: string): BundleVerificationResult => ({
    status: "invalid",
    bundleHash: "unavailable",
    datasetMatch: "not-compared",
    messages: [message]
  });
  if (!isRecord(value) || !isRecord(value.integrity) || !isRecord(value.dataset)) {
    return invalid("The selected file is not a DarkFinMo reproducibility bundle.");
  }
  const bundle = value;
  const integrity = value.integrity;
  const legacy = value.schemaVersion === "darkfinmo.reproducibility.v1"
    && integrity.canonicalization === "DarkFinmo stable JSON v1";
  const current = value.schemaVersion === "darkfinmo.reproducibility.v2"
    && integrity.canonicalization === "DarkFinmo stable JSON v2";
  if (!legacy && !current) {
    return invalid("The bundle schema or canonicalization version is not supported.");
  }
  if (
    integrity.algorithm !== "SHA-256"
    || integrity.rawDatasetIncluded !== false
    || integrity.predictionRowsIncluded !== false
    || !Array.isArray(value.limitations)
    || integrity.datasetFingerprint !== value.dataset.fingerprint
    || integrity.datasetFingerprintStatus !== value.dataset.fingerprintStatus
  ) {
    return invalid("The bundle integrity metadata is incomplete or internally inconsistent.");
  }
  const expectedBundleHash = integrity.bundleFingerprint;
  if (expectedBundleHash !== null && (typeof expectedBundleHash !== "string" || !/^[a-f0-9]{64}$/.test(expectedBundleHash))) {
    return invalid("The bundle fingerprint is not a valid SHA-256 value.");
  }

  const { integrity: _integrity, ...withLimitations } = bundle;
  let hashInput: Record<string, unknown> = withLimitations;
  if (legacy) {
    const { limitations: _limitations, ...legacyPayload } = withLimitations;
    hashInput = legacyPayload;
  }
  const calculatedBundleHash = expectedBundleHash
    ? await sha256(stableJson(hashInput), cryptoProvider)
    : null;
  let bundleHash: BundleVerificationResult["bundleHash"] = "unavailable";
  if (expectedBundleHash && calculatedBundleHash) {
    bundleHash = calculatedBundleHash === expectedBundleHash ? "verified" : "mismatch";
  }

  let datasetMatch: BundleVerificationResult["datasetMatch"] = "not-compared";
  const messages: string[] = [];
  if (bundleHash === "verified") {
    messages.push("The bundle SHA-256 fingerprint matches its exported content. This is an integrity check, not a digital signature.");
  } else if (bundleHash === "mismatch") {
    messages.push("The bundle content no longer matches its stored SHA-256 fingerprint.");
  } else {
    messages.push("The bundle hash could not be checked because a stored fingerprint or Web Crypto support is unavailable.");
  }

  if (currentAnalysis) {
    const storedDatasetHash = value.dataset.fingerprint;
    const storedStatus = value.dataset.fingerprintStatus;
    if (
      typeof storedDatasetHash !== "string"
      || !/^[a-f0-9]{64}$/.test(storedDatasetHash)
      || storedStatus !== "available"
      || !Number.isFinite(currentAnalysis.fileSize)
      || currentAnalysis.fileSize < 0
      || currentAnalysis.fileSize > MAX_DATASET_FINGERPRINT_BYTES
    ) {
      datasetMatch = "unavailable";
      messages.push("The dataset fingerprint could not be compared; one fingerprint is unavailable or the loaded file exceeds the 20 MiB hashing limit.");
    } else {
      const currentHash = await sha256(stableJson(datasetFingerprintInput(currentAnalysis)), cryptoProvider);
      if (!currentHash) {
        datasetMatch = "unavailable";
        messages.push("Web Crypto could not calculate the loaded dataset fingerprint.");
      } else if (currentHash === storedDatasetHash) {
        datasetMatch = "match";
        messages.push("The currently loaded dataset matches the bundle's parsed-table fingerprint.");
      } else {
        datasetMatch = "mismatch";
        messages.push("The currently loaded dataset does not match the bundle's parsed-table fingerprint.");
      }
    }
  }

  const status: BundleVerificationResult["status"] =
    bundleHash === "mismatch" || datasetMatch === "mismatch"
      ? "modified"
      : bundleHash === "verified" ? "verified" : "unverifiable";
  return { status, bundleHash, datasetMatch, messages };
}
