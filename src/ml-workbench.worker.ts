import { runMlTask } from "./ml-engine.js";
import type { MlWorkerRequest, MlWorkerResponse } from "./ml-workbench.types";

const workerScope = self as unknown as {
  addEventListener: (type: "message", listener: (event: MessageEvent<MlWorkerRequest>) => void) => void;
  postMessage: (message: MlWorkerResponse) => void;
};

workerScope.addEventListener("message", (event) => {
  try {
    const result = runMlTask(event.data.dataset, event.data.options);
    workerScope.postMessage({ id: event.data.id, ok: true, result });
  } catch (error) {
    workerScope.postMessage({
      id: event.data.id,
      ok: false,
      error: error instanceof Error ? error.message : "The model run failed.",
    });
  }
});
