import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";
import { BROWSER_MODEL_ARTIFACT_PINS } from "./browser-model-artifact-manifest";
import { BROWSER_MODEL_SOURCE_INVENTORY } from "./browser-model-source-inventory.mjs";
import { createBrowserModelArtifactCacheGate } from "./browser-model-artifact-cache-gate.mjs";

// One WebLLM handler owns the single on-device model engine for this page.
// The gate protects both cache hits and network writes before model bytes reach
// WebLLM's tensor loader. A model load is not exposed as ready until a complete
// exact-byte attestation is returned through WebLLM's existing progress channel.
const artifactGate = createBrowserModelArtifactCacheGate({
  cacheStorage: self.caches,
  fetcher: self.fetch.bind(self),
  artifactPins: BROWSER_MODEL_ARTIFACT_PINS,
  sourceInventory: BROWSER_MODEL_SOURCE_INVENTORY,
});
artifactGate.install();

const handler = new WebWorkerMLCEngineHandler();

function publishArtifactResult(result: {
  darkfinmoArtifactAttestation?: unknown;
  darkfinmoArtifactAttestationError?: string;
}) {
  handler.postMessage({
    kind: "initProgressCallback",
    uuid: "",
    content: {
      progress: 1,
      text: result.darkfinmoArtifactAttestation
        ? "All pinned Browser model artifacts were verified."
        : "Browser model artifact verification failed.",
      ...result,
    },
  });
}

self.onmessage = (message: MessageEvent) => {
  const payload = message.data as {
    kind?: string;
    uuid?: string;
    content?: { modelId?: unknown };
  };

  if (payload?.kind === "reload") {
    const modelId = typeof payload.content?.modelId === "string" ? payload.content.modelId : "";
    try {
      artifactGate.beginModelLoad(modelId);
    } catch (error) {
      handler.postMessage({
        kind: "throw",
        uuid: typeof payload.uuid === "string" ? payload.uuid : "",
        content: error instanceof Error ? error.message : "Browser model artifact gate could not start.",
      });
      return;
    }

    handler.onmessage(message, () => {
      void artifactGate.createAttestation().then(
        (attestation) => publishArtifactResult({ darkfinmoArtifactAttestation: attestation }),
        (error) => publishArtifactResult({
          darkfinmoArtifactAttestationError: error instanceof Error
            ? error.message
            : "Browser model artifact verification failed.",
        }),
      );
    });
    return;
  }

  handler.onmessage(message);
};
