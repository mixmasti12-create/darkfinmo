import { parseCsv, CSV_LIMITS } from "./tabular-csv.js";
import { profileDataset } from "./dataset-profile.js";
import { describeDataset } from "./descriptive-stats.js";
import { calculateCorrelations } from "./correlation.js";
import type { WorkerRequest, WorkerResponse } from "./data-studio.types";

const workerScope = self as unknown as {
  addEventListener: (type: "message", listener: (event: MessageEvent<WorkerRequest>) => void) => void;
  postMessage: (message: WorkerResponse) => void;
};

workerScope.addEventListener("message", (event) => {
  void analyzeFile(event.data);
});

async function analyzeFile(request: WorkerRequest) {
  try {
    if (request.file.size > CSV_LIMITS.maxBytes) {
      throw new Error("The file is larger than the 10 MiB Data Studio limit.");
    }
    const buffer = await request.file.arrayBuffer();
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      throw new Error("The file is not valid UTF-8. Save it as UTF-8 CSV and try again.");
    }
    if (text.includes("\u0000")) throw new Error("The selected file appears to be binary, not a CSV text file.");

    const dataset = parseCsv(text, {
      delimiter: request.delimiter,
      hasHeader: request.hasHeader,
    });
    const profile = profileDataset(dataset);
    const stats = describeDataset(dataset, profile);
    const correlations = calculateCorrelations(dataset, profile);

    workerScope.postMessage({
      id: request.id,
      ok: true,
      result: {
        dataset,
        profile,
        stats,
        correlations,
        fileName: request.file.name,
        fileSize: request.file.size,
      },
    });
  } catch (error) {
    workerScope.postMessage({
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : "The dataset could not be analyzed.",
    });
  }
}
