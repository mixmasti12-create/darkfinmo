/**
 * Immutable source pins for the four browser-local models exposed by DarkFinMo.
 *
 * This is a partial artifact-integrity boundary, not a complete model digest:
 * WebLLM 0.2.89 verifies the model-library WASM SRI below. The current public
 * WebLLM API cannot verify config/tokenizer SRI and does not verify weight shards.
 * Keep modelDigest null and benchmarkEligible false until a trusted loader verifies
 * every required byte, including cached tensor shards.
 */
export interface BrowserModelArtifactPin {
  readonly schemaVersion: 1;
  readonly modelId: string;
  readonly modelRepository: string;
  readonly modelRevision: string;
  readonly modelUrl: string;
  readonly webLlmPackageVersion: "0.2.89";
  readonly modelLibraryRepositoryRevision: string;
  readonly modelLibraryPath: string;
  readonly modelLibraryUrl: string;
  readonly modelLibrarySha256: string;
  readonly modelLibrarySri: string;
  readonly configSri: null;
  readonly tokenizerSri: null;
  readonly weightsContentVerified: false;
  readonly benchmarkEligible: false;
  readonly modelDigest: null;
}

const MODEL_LIBRARY_REPOSITORY_REVISION =
  "146ed9cd4b4062e967b017fd2291f7106b50599f";
const MODEL_LIBRARY_ROOT =
  "https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/"
  + MODEL_LIBRARY_REPOSITORY_REVISION
  + "/web-llm-models/v0_2_87/base/";

function createPin(input: {
  modelId: string;
  modelRepository: string;
  modelRevision: string;
  modelLibraryPath: string;
  modelLibrarySha256: string;
  modelLibrarySri: string;
}): BrowserModelArtifactPin {
  const modelUrl = "https://huggingface.co/" + input.modelRepository
    + "/resolve/" + input.modelRevision;
  const modelLibraryUrl = MODEL_LIBRARY_ROOT + input.modelLibraryPath;
  return Object.freeze({
    schemaVersion: 1 as const,
    modelId: input.modelId,
    modelRepository: input.modelRepository,
    modelRevision: input.modelRevision,
    modelUrl,
    webLlmPackageVersion: "0.2.89" as const,
    modelLibraryRepositoryRevision: MODEL_LIBRARY_REPOSITORY_REVISION,
    modelLibraryPath: input.modelLibraryPath,
    modelLibraryUrl,
    modelLibrarySha256: input.modelLibrarySha256,
    modelLibrarySri: input.modelLibrarySri,
    configSri: null,
    tokenizerSri: null,
    weightsContentVerified: false as const,
    benchmarkEligible: false as const,
    modelDigest: null,
  });
}

/**
 * WASM SRI values were computed from the exact file bytes at the pinned
 * binary-mlc-llm-libs commit. They are verified by WebLLM before use.
 * HF revisions pin the model repository snapshot, but config/tokenizer content
 * hashes and weight-shard verification remain intentionally unset.
 */
export const BROWSER_MODEL_ARTIFACT_PINS: Readonly<Record<string, BrowserModelArtifactPin>> =
  Object.freeze({
    "Llama-3.2-1B-Instruct-q4f16_1-MLC": createPin({
      modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
      modelRepository: "mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC",
      modelRevision: "2a37b0a5ecb622d51ddc2fac74de0b95872affd7",
      modelLibraryPath: "Llama-3.2-1B-Instruct-q4f16_1_cs1k-webgpu.wasm",
      modelLibrarySha256: "8dbd7e81d39291f2666176b846f36d924a603e9480bac739ee5fc0d22f74b1fd",
      modelLibrarySri: "sha256-jb1+gdOSkfJmYXa4RvNtkkpgPpSAusc57l/A0i90sf0=",
    }),
    "Llama-3.2-1B-Instruct-q4f32_1-MLC": createPin({
      modelId: "Llama-3.2-1B-Instruct-q4f32_1-MLC",
      modelRepository: "mlc-ai/Llama-3.2-1B-Instruct-q4f32_1-MLC",
      modelRevision: "a949835e0f9a65335bd834db02a44cf8fae34020",
      modelLibraryPath: "Llama-3.2-1B-Instruct-q4f32_1_cs1k-webgpu.wasm",
      modelLibrarySha256: "d42643deeb496d4a3486ddf066fe34efec32a4a51b14443301f8212a5f015642",
      modelLibrarySri: "sha256-1CZD3utJbUo0ht3wZv407+wypKUbFEQzAfghKl8BVkI=",
    }),
    "SmolLM2-360M-Instruct-q4f16_1-MLC": createPin({
      modelId: "SmolLM2-360M-Instruct-q4f16_1-MLC",
      modelRepository: "mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC",
      modelRevision: "3a622fd89e0216e8bb10c410c007c786baa8a033",
      modelLibraryPath: "SmolLM2-360M-Instruct-q4f16_1_cs1k-webgpu.wasm",
      modelLibrarySha256: "bdb36e6719d7c22b086360456651233afe35c494407ccf1b52450a6ad07b6d45",
      modelLibrarySri: "sha256-vbNuZxnXwisIY2BFZlEjOv41xJRAfM8bUkUKatB7bUU=",
    }),
    "SmolLM2-360M-Instruct-q4f32_1-MLC": createPin({
      modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
      modelRepository: "mlc-ai/SmolLM2-360M-Instruct-q4f32_1-MLC",
      modelRevision: "1e6b2ca3684e2bc8a6d39eb36e8d6cd51eb12bda",
      modelLibraryPath: "SmolLM2-360M-Instruct-q4f32_1_cs1k-webgpu.wasm",
      modelLibrarySha256: "f7a7faecbf17327e66d5cef5a013eaec6ba667de929280078c87beed1a4eb868",
      modelLibrarySri: "sha256-96f67L8XMn5m1c71oBPq7GumZ96SkoAHjIe+7RpOuGg=",
    }),
  });

export function getBrowserModelArtifactPin(modelId: string): BrowserModelArtifactPin | null {
  return BROWSER_MODEL_ARTIFACT_PINS[modelId] ?? null;
}

export interface BrowserModelAppConfigRecord {
  readonly model_id: string;
  readonly model: string;
  readonly model_lib: string;
  readonly integrity?: {
    readonly config?: string;
    readonly model_lib?: string;
    readonly tokenizer?: Readonly<Record<string, string>>;
    readonly onFailure?: "error" | "warn";
  };
}

/**
 * Clone the upstream prebuilt list and pin only DarkFinMo's approved models.
 * Unknown/prebuilt models are retained unchanged and are not exposed through
 * the DarkFinMo browser model catalogue.
 */
export function pinBrowserModelRecords<T extends BrowserModelAppConfigRecord>(
  records: readonly T[],
): T[] {
  return records.map((record) => {
    const pin = getBrowserModelArtifactPin(record.model_id);
    if (!pin) return record;
    return {
      ...record,
      model: pin.modelUrl,
      model_lib: pin.modelLibraryUrl,
      integrity: {
        ...(record.integrity ?? {}),
        model_lib: pin.modelLibrarySri,
        onFailure: "error",
      },
    } as T;
  });
}
