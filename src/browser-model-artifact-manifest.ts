/**
 * Immutable source pins for the four browser-local models exposed by DarkFinMo.
 *
 * This static manifest is not itself proof that a model was loaded. The dedicated
 * browser integrity worker verifies ordinary config/tokenizer files against their
 * Git blob identities, tensor shards against SHA-256, and the WASM library against
 * its SHA-256/SRI pin. It emits a composite loader attestation only after each
 * manifest entry has been consumed and verified from the network or Cache API.
 * Static modelDigest/benchmarkEligible fields remain null/false until the runtime
 * registry independently replays that complete attestation.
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
  readonly modelLibrarySizeBytes: number;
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
  modelLibrarySizeBytes: number;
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
    modelLibrarySizeBytes: input.modelLibrarySizeBytes,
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
      modelLibrarySizeBytes: 6295402,
      modelLibrarySha256: "8dbd7e81d39291f2666176b846f36d924a603e9480bac739ee5fc0d22f74b1fd",
      modelLibrarySri: "sha256-jb1+gdOSkfJmYXa4RvNtkkpgPpSAusc57l/A0i90sf0=",
    }),
    "Llama-3.2-1B-Instruct-q4f32_1-MLC": createPin({
      modelId: "Llama-3.2-1B-Instruct-q4f32_1-MLC",
      modelRepository: "mlc-ai/Llama-3.2-1B-Instruct-q4f32_1-MLC",
      modelRevision: "a949835e0f9a65335bd834db02a44cf8fae34020",
      modelLibraryPath: "Llama-3.2-1B-Instruct-q4f32_1_cs1k-webgpu.wasm",
      modelLibrarySizeBytes: 6181403,
      modelLibrarySha256: "d42643deeb496d4a3486ddf066fe34efec32a4a51b14443301f8212a5f015642",
      modelLibrarySri: "sha256-1CZD3utJbUo0ht3wZv407+wypKUbFEQzAfghKl8BVkI=",
    }),
    "SmolLM2-360M-Instruct-q4f16_1-MLC": createPin({
      modelId: "SmolLM2-360M-Instruct-q4f16_1-MLC",
      modelRepository: "mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC",
      modelRevision: "3a622fd89e0216e8bb10c410c007c786baa8a033",
      modelLibraryPath: "SmolLM2-360M-Instruct-q4f16_1_cs1k-webgpu.wasm",
      modelLibrarySizeBytes: 6612452,
      modelLibrarySha256: "bdb36e6719d7c22b086360456651233afe35c494407ccf1b52450a6ad07b6d45",
      modelLibrarySri: "sha256-vbNuZxnXwisIY2BFZlEjOv41xJRAfM8bUkUKatB7bUU=",
    }),
    "SmolLM2-360M-Instruct-q4f32_1-MLC": createPin({
      modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
      modelRepository: "mlc-ai/SmolLM2-360M-Instruct-q4f32_1-MLC",
      modelRevision: "1e6b2ca3684e2bc8a6d39eb36e8d6cd51eb12bda",
      modelLibraryPath: "SmolLM2-360M-Instruct-q4f32_1_cs1k-webgpu.wasm",
      modelLibrarySizeBytes: 6581364,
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


/**
 * Pinned files actually consumed by WebLLM 0.2.89.
 *
 * Git LFS object IDs are SHA-256 of the complete binary file. Ordinary files
 * in these Hugging Face snapshots use Git blob SHA-1 (the Git object header
 * "blob <size>\0" is included when validating). The worker enforces both
 * identities on Cache API hits and network fetches. This is still not a
 * SHA-256-only whole-model attestation, so benchmark eligibility remains false.
 */
export type BrowserModelIntegrityAlgorithm = "sha256" | "git-sha1";
export interface BrowserModelIntegrityFile {
  readonly path: string;
  readonly cacheName: "webllm/model" | "webllm/config" | "webllm/wasm";
  readonly algorithm: BrowserModelIntegrityAlgorithm;
  readonly expected: string;
  readonly size: number | null;
}

const configFile = (expected: string, size: number): BrowserModelIntegrityFile => Object.freeze({
  path: "mlc-chat-config.json", cacheName: "webllm/config",
  algorithm: "git-sha1", expected, size,
});
const modelGitFile = (path: string, expected: string, size: number): BrowserModelIntegrityFile => Object.freeze({
  path, cacheName: "webllm/model", algorithm: "git-sha1", expected, size,
});
const modelLfsFile = (path: string, expected: string, size: number): BrowserModelIntegrityFile => Object.freeze({
  path, cacheName: "webllm/model", algorithm: "sha256", expected, size,
});

const LLAMA_SHARED_FILES: readonly BrowserModelIntegrityFile[] = Object.freeze([
  modelGitFile("tokenizer.json", "5cc5f00a5b203e90a27a3bd60d1ec393b07971e8", 9085657),
]);

const SMOL_SHARED_FILES: readonly BrowserModelIntegrityFile[] = Object.freeze([
  modelGitFile("tokenizer.json", "f922b1797f0c88e71addc8393787831f2477a4bd", 2104556),
]);

const MODEL_INTEGRITY_FILES: Readonly<Record<string, readonly BrowserModelIntegrityFile[]>> =
  Object.freeze({
    "Llama-3.2-1B-Instruct-q4f16_1-MLC": Object.freeze([
      configFile("8d9ffe829f2787c0b809ab20d4d93cd00c4385a0", 2329),
      modelGitFile("tensor-cache.json", "bb1512a5080d3ea19199445f7461882c70e5c147", 67081),
      ...LLAMA_SHARED_FILES,
      modelLfsFile("params_shard_0.bin", "17f0334f88adb9a6a23cc702b1fd895e6a159d164eae2520358c8c1d3fccc9ed", 131334144),
      modelLfsFile("params_shard_1.bin", "76b9e11e8fdb82d6d3edbba334bbf59f6fd080e8138baf6bca956af9c886c956", 16777216),
      modelLfsFile("params_shard_2.bin", "203ba6b3283b604a8200a1f06051f85c5a9003a606ba89c2f5d47ce9d08ee2fa", 31498240),
      modelLfsFile("params_shard_3.bin", "e1bc66ba5102f6971c0ff430234405a3a5831f13ff88301f02094fe50cb0764a", 30679040),
      modelLfsFile("params_shard_4.bin", "19d1b44307b23060f5f3acee5a0b5abf22fcfea4a3d2e8f4469d00aeec5a4ce3", 32116736),
      modelLfsFile("params_shard_5.bin", "aa2a7f2ec3a7f3ac0c42e698bec4a3ce30e8ebfabe1f9d7f4bede1ddbb92e1e8", 16777216),
      modelLfsFile("params_shard_6.bin", "2a2d03e4a918dbd3ac1899fb155147013959edbd5cf233947d6900936fc7a419", 25444352),
      modelLfsFile("params_shard_7.bin", "0918287f31f10dd760ed405ca10571dce9fcb621f42978cd3b5c0d2dce6b4304", 31854592),
      modelLfsFile("params_shard_8.bin", "a34bdd87a4d0ccb5baec1e5bfbd66bb407d04bb3d8d966d53c8bff9ebcae5093", 30679040),
      modelLfsFile("params_shard_9.bin", "a9b2a284c794fc23919a74210ec5cda44f9068126e37ad33c7547c812954cd01", 32116736),
      modelLfsFile("params_shard_10.bin", "bf02d53bd89d7c7f46b2f64d9d851cdf1b4a4dd1b873369e633e97056307f8d5", 16777216),
      modelLfsFile("params_shard_11.bin", "578a5f48dac3bc367c8ad2b3da30148686366f1b5d626de2e4083a115a985e67", 25444352),
      modelLfsFile("params_shard_12.bin", "1237ea88c9640ad3498cb59222c2a3a1d5ec47fa91a52c409f1ad9b53a4ada59", 31854592),
      modelLfsFile("params_shard_13.bin", "42e95969cf75ffce16661b77704cdb556dcc499070b026ce8f350235348e5584", 30679040),
      modelLfsFile("params_shard_14.bin", "d7c96577cee90e7254a18af800480c249e0860b3b887e0497647032ea4eb1c59", 32116736),
      modelLfsFile("params_shard_15.bin", "88cf9a9d4a903b765e17528be0462be1abd6b328de02b830b8d37e32deb55fbc", 16777216),
      modelLfsFile("params_shard_16.bin", "aac1472bd13261a475c06e3aaa5fc87dd78b5a2c97a2cdac7ace244158e5035e", 25444352),
      modelLfsFile("params_shard_17.bin", "e8b201b70ba99337c84fe9611e18f1e48564a273168cf5cdb6fcb173dfec749c", 31854592),
      modelLfsFile("params_shard_18.bin", "ed30fdf696b521b2ed18d91933d965f9aaecf23601d1f5b0a215598cc2bfae69", 30679040),
      modelLfsFile("params_shard_19.bin", "d93f253fdf638757eb0003d7d9b0f75ae7c9c4e36323c5df5f486dcde9790249", 32116736),
      modelLfsFile("params_shard_20.bin", "2bcd8a5d7a3841cc9ded6b3d46fe63adb845dbabf83ee08164b8676161e8cd6a", 16777216),
      modelLfsFile("params_shard_21.bin", "2b0072e9cbdc7698cf2eefe9355e2281b1a817f58894f1b3b2f15e103de799c3", 25444352),
    ]),
    "Llama-3.2-1B-Instruct-q4f32_1-MLC": Object.freeze([
      configFile("f0e3a98b2d38b9bc78574da8bd4780d7b0bd4672", 2329),
      modelGitFile("tensor-cache.json", "622717de1ecebf2f816061c7c294f357f3909df9", 67081),
      ...LLAMA_SHARED_FILES,
      modelLfsFile("params_shard_0.bin", "c93344d30f248b83096f6528db6acccbd373bd2bdfec25cab5e7482505c0320b", 131334144),
      modelLfsFile("params_shard_1.bin", "ba4882bdc7778aa73cbe03e7533ab60606bfefb8855b5312764dfb703e868276", 16777216),
      modelLfsFile("params_shard_2.bin", "e5b3f8264811dcfa2578bb5dd67cf4282ff3d360cfd41c2bcec6c49088fc356b", 31498240),
      modelLfsFile("params_shard_3.bin", "cd3bed09ce74cc0c5f1c998a2780848cb224de345fb7b637633dc9ea33a4bd79", 30679040),
      modelLfsFile("params_shard_4.bin", "4d256e7a0ececd8fc697388417cddbf304c56acdfdec6a5e02b7f2bc8d287e4b", 32116736),
      modelLfsFile("params_shard_5.bin", "caad36282f3a2d5424f844d481d678a57edbdba1ce1b0d2dcb2bfcdd187fc2d9", 16777216),
      modelLfsFile("params_shard_6.bin", "ba7255a60854750c269a485bc94ab4957eeeb91f3f6be68a01789abd1a312db6", 25444352),
      modelLfsFile("params_shard_7.bin", "2992779d16cbef5e24acd99703d3d16addd11d9a35be182d4279caaf0ea7dfb9", 31854592),
      modelLfsFile("params_shard_8.bin", "7bf012434355fbe342fb57fd1fca36e25693f4975d70ceef85611a31130b2bd6", 30679040),
      modelLfsFile("params_shard_9.bin", "9b4dc1c56a7274781c6e45b5bf6a5f6bdb3ddf4647ba1f5e2d5686e60cfbf87f", 32116736),
      modelLfsFile("params_shard_10.bin", "90d6925f3623605576a7be04a1f15547d4b47244e61ccaffaf315d3d8a0f6145", 16777216),
      modelLfsFile("params_shard_11.bin", "7301647414d98b5890cb4bad794442b10445ed97e03b28ffaf0ee90270dc97ac", 25444352),
      modelLfsFile("params_shard_12.bin", "9fbfe92ad0eb86809e9525824102ceff8200cab639cdd37fb9892322f75381b8", 31854592),
      modelLfsFile("params_shard_13.bin", "dcf52d3a1bc7aeb1dc96dac92be7885908a1196b2e65b3d7b9c66b4e64f9613e", 30679040),
      modelLfsFile("params_shard_14.bin", "e5bf82773bce19d65d9d8655d08d1f7ee047f60d950ed81a1145798e3391a3aa", 32116736),
      modelLfsFile("params_shard_15.bin", "38bcbcddbda9cc72f0ca703a7e0e3af6598a80f67df39f76675a989946986c8f", 16777216),
      modelLfsFile("params_shard_16.bin", "d77696925172fe9ca1207444eb799c47fd3365de28d3f9cc96bfb45d869bfe60", 25444352),
      modelLfsFile("params_shard_17.bin", "00e092346ef08f23ee796a9d07aa58f4de68cc9a8bcd3ff8102f923d456efe14", 31854592),
      modelLfsFile("params_shard_18.bin", "0684503c0dd5b6ed1ccfc85dac87de534e88d74efcf0d6c50e721e970a8eeeea", 30679040),
      modelLfsFile("params_shard_19.bin", "a822f3543a9962a1347baac1271a5350b21d2fb01e9b2f1f8f16d22e0ceb146e", 32116736),
      modelLfsFile("params_shard_20.bin", "d0b1ef742915c2047db93480cc1591f5310ac3bf3d93fc3f1d12473fe428e5c0", 16777216),
      modelLfsFile("params_shard_21.bin", "57fd58bfdec306f3848d5381258d004dd6aa7ddd474cad9138b51d5adb68159c", 25444352),
    ]),
    "SmolLM2-360M-Instruct-q4f16_1-MLC": Object.freeze([
      configFile("cf7206379d83793b22ba149cdce7ff4d8ce09f15", 2021),
      modelGitFile("tensor-cache.json", "7b6cf40ab27adaeb2cc70e7586aa784abfe2b972", 124230),
      ...SMOL_SHARED_FILES,
      modelLfsFile("params_shard_0.bin", "5d5807a95573ed1d72e8c7f2bac2911ba1ad78bb486ab9745693eb51e8b7616c", 33459840),
      modelLfsFile("params_shard_1.bin", "7f6901def1d79db3c3eabca3e271ce7af131d3bec599971b98ad66f3cdbc3729", 33200640),
      modelLfsFile("params_shard_2.bin", "bb2d45b7b35602e0667575de94f750dd1ec5cd5d01a840c2f2fb9bdc553fc66a", 33200640),
      modelLfsFile("params_shard_3.bin", "0f5c419205d2d03508dbd10f937c1508902ae4ea5330a6493b3e2e7ef0df7ed0", 33200640),
      modelLfsFile("params_shard_4.bin", "959bd10c37b9634a077e636be15e59059bea6a9a152de2e7bab81d248d0644e6", 33200640),
      modelLfsFile("params_shard_5.bin", "99c3b1c9ef35f322013e07c607ae9c271e5895138e347a7e60acbbe1645407e8", 33200640),
      modelLfsFile("params_shard_6.bin", "09b74f2ad1f35fcacc6567b6b6b0fc4a69dd6191dd94fad413a252096693c8c2", 4151040),
    ]),
    "SmolLM2-360M-Instruct-q4f32_1-MLC": Object.freeze([
      configFile("9f2bccf699b93033af36211f633e381a887fc976", 2021),
      modelGitFile("tensor-cache.json", "f7e7dd4de912cda43a1c910249a7f4cd32d71710", 124230),
      ...SMOL_SHARED_FILES,
      modelLfsFile("params_shard_0.bin", "65a16852a3537d8690e2145a5d438e8bbca53f6a5d367ee38bb5ace215910a2e", 33459840),
      modelLfsFile("params_shard_1.bin", "212c7c931a324fa02c9c60f295e0ea523c8256e2daf99bcf983237fe3294fdbe", 33200640),
      modelLfsFile("params_shard_2.bin", "f24d3b8e58c26719bd9d951dc60907f6bede7c39d15c2b0e9479238fa8f2a1aa", 33200640),
      modelLfsFile("params_shard_3.bin", "cb80fe8b1e636da1b5097fbc4c782f7fb40c7ad5b705c09463cdbf1c110a0342", 33200640),
      modelLfsFile("params_shard_4.bin", "86807f710055b7d98fe3f4ab66a1d65e2d3d675556705b27c4f7b0b56ced02b2", 33200640),
      modelLfsFile("params_shard_5.bin", "f706cd8d4096d7bce669f8f8e508a530f101848b3daa6052a62c5942d66cab48", 33200640),
      modelLfsFile("params_shard_6.bin", "4c8666de839e1de48bc7b1344985a230d8904b03def1bdcc722595ce7449aad0", 4151040),
    ]),
  });

export function getBrowserModelIntegrityFiles(modelId: string): readonly BrowserModelIntegrityFile[] {
  const pin = getBrowserModelArtifactPin(modelId);
  const files = MODEL_INTEGRITY_FILES[modelId];
  if (!pin || !files) throw new Error("No reviewed Browser model integrity manifest exists for " + modelId + ".");
  return Object.freeze([
    ...files,
    Object.freeze({
      path: pin.modelLibraryUrl,
      cacheName: "webllm/wasm" as const,
      algorithm: "sha256" as const,
      expected: pin.modelLibrarySha256,
      size: pin.modelLibrarySizeBytes,
    }),
  ]);
}

export function getBrowserModelIntegrityFileUrl(
  modelId: string,
  file: BrowserModelIntegrityFile,
): string {
  if (file.cacheName === "webllm/wasm") return file.path;
  const pin = getBrowserModelArtifactPin(modelId);
  if (!pin) throw new Error("No reviewed Browser model integrity pin exists for " + modelId + ".");
  const base = pin.modelUrl.endsWith("/") ? pin.modelUrl : pin.modelUrl + "/";
  return new URL(file.path, base).href;
}
