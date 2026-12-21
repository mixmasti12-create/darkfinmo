import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { runWithTimeout } from "./async-operation-timeout.mjs";

import { EntityCoreChat } from "./entity-core-chat";
import { EntityCoreAgentControls } from "./entity-core-agent-controls";
import { EntityCoreRecoveryControls } from "./entity-core-recovery-controls";
import "./entity-core-home.css";

const diagnosticsEnabled = import.meta.env.VITE_ENABLE_DEVICE_DIAGNOSTICS === "true";
const ENTITY_CORE_PANEL_CHUNK_TIMEOUT_MS = 60_000;

function loadEntityCorePanel<T>(label: string, importer: () => Promise<T>): Promise<T> {
  return runWithTimeout(importer, {
    timeoutMs: ENTITY_CORE_PANEL_CHUNK_TIMEOUT_MS,
    errorMessage: `Loading ${label} took longer than 60 seconds. Check your connection and reload the page.`,
  });
}

const AutonomousEntityConsole = lazy(() =>
  loadEntityCorePanel("Entity Core tools", () =>
    import("./autonomous-entity-console").then((module) => ({ default: module.AutonomousEntityConsole })),
  ),
);

const EntityCoreDiagnostics = lazy(() =>
  loadEntityCorePanel("Entity Core diagnostics", () =>
    import("./entity-core-diagnostics").then((module) => ({ default: module.EntityCoreDiagnostics })),
  ),
);

const DigitalWorkforceOutcomes = lazy(() =>
  loadEntityCorePanel("workforce outcomes", () =>
    import("./digital-workforce-outcomes-panel").then((module) => ({ default: module.DigitalWorkforceOutcomes })),
  ),
);

class EntityCorePanelErrorBoundary extends Component<
  { label: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown): { error: Error } {
    return {
      error: error instanceof Error ? error : new Error("The Entity Core panel failed to load."),
    };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="notice" role="alert">
          <strong>Unable to load {this.props.label}.</strong>
          <p>{this.state.error.message}</p>
          <button type="button" className="btn" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

type EntityCorePanelId = "entity-memory-status" | "entity-skills-title";

export function EntityCoreHome() {
  const [showResearchTools, setShowResearchTools] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{ id: EntityCorePanelId; sequence: number } | null>(null);
  const focusSequence = useRef(0);

  useEffect(() => {
    const openSection = (event: Event) => {
      const target = (event as CustomEvent<unknown>).detail;
      if (target !== "entity-memory-status" && target !== "entity-skills-title") return;
      focusSequence.current += 1;
      setFocusTarget({ id: target, sequence: focusSequence.current });
      setShowResearchTools(true);
    };
    document.addEventListener("darkfinmo:entity-core-open-section", openSection);
    return () => document.removeEventListener("darkfinmo:entity-core-open-section", openSection);
  }, []);

  useEffect(() => {
    if (!showResearchTools || !focusTarget) return;
    document.getElementById(focusTarget.id)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [showResearchTools, focusTarget]);

  return (
    <div className="entity-core-home">
      <EntityCoreAgentControls />
      <EntityCoreRecoveryControls />
      <EntityCoreChat />
      <EntityCorePanelErrorBoundary label="Workforce outcomes">
        <Suspense fallback={<div className="notice" role="status" aria-live="polite">Loading workforce outcomes…</div>}>
          <DigitalWorkforceOutcomes />
        </Suspense>
      </EntityCorePanelErrorBoundary>
      <section className="entity-core-tools-toggle">
        <div>
          <strong>Knowledge, skills and specialist tools</strong>
          <p>Open the shared memory, versioned skills, model runtime, document intake, experience review and task ledger.</p>
        </div>
        <button type="button" className="btn" aria-expanded={showResearchTools}
          onClick={() => setShowResearchTools((current) => !current)}>
          {showResearchTools ? "Hide tools" : "Open tools"}
        </button>
      </section>
      {showResearchTools ? (
        <EntityCorePanelErrorBoundary label="Knowledge and specialist tools">
          <Suspense fallback={<div className="notice" role="status" aria-live="polite">Loading Entity Core tools…</div>}>
            <AutonomousEntityConsole />
          </Suspense>
        </EntityCorePanelErrorBoundary>
      ) : null}
      {diagnosticsEnabled ? (
        <EntityCorePanelErrorBoundary label="Diagnostics">
          <Suspense fallback={<div className="notice" role="status" aria-live="polite">Loading diagnostics…</div>}>
            <EntityCoreDiagnostics />
          </Suspense>
        </EntityCorePanelErrorBoundary>
      ) : null}
    </div>
  );
}
