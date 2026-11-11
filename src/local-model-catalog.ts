export interface LocalModelCandidate {
  id: string; name: string; publisher: string; repository: string; revision: string;
  license: "Apache-2.0"; task: "text-generation"; parameters: number;
  weightsFile: string; weightsBytes: number; backend: "wasm";
  modelCardUrl: string; licenseUrl: string; status: "candidate";
  downloadEnabled: false; reason: string;
}
export const LOCAL_MODEL_CANDIDATES: readonly LocalModelCandidate[] = Object.freeze([
  Object.freeze({
    id: "smollm2-360m-instruct-q4", name: "SmolLM2 360M Instruct (ONNX Q4)",
    publisher: "Hugging Face TB", repository: "HuggingFaceTB/SmolLM2-360M-Instruct",
    revision: "6849e9f43f1a64e4604f0ef9d23adc8af4b4508f", license: "Apache-2.0", task: "text-generation",
    parameters: 360_000_000, weightsFile: "onnx/model_q4.onnx", weightsBytes: 388_000_000,
    backend: "wasm", modelCardUrl: "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct",
    licenseUrl: "https://www.apache.org/licenses/LICENSE-2.0", status: "candidate",
    downloadEnabled: false,
    reason: "Candidate only. Complete tokenizer/config/runtime manifest and per-file integrity hashes must be pinned and verified before download is enabled."
  })
]);
export function formatModelBytes(bytes: number): string {
  if (!Number.isSafeInteger(bytes) || bytes < 0) return "Size not verified";
  if (bytes < 1024) return bytes + " B";
  const units = ["KiB", "MiB", "GiB", "TiB"]; let value = bytes; let index = -1;
  do { value /= 1024; index += 1; } while (value >= 1024 && index < units.length - 1);
  return value.toFixed(1) + " " + units[index];
}
export function getLocalModelCandidate(id: string): LocalModelCandidate | null {
  return LOCAL_MODEL_CANDIDATES.find(candidate => candidate.id === id) ?? null;
}
