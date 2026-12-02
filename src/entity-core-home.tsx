import { useState } from "react";
import { AutonomousEntityConsole } from "./autonomous-entity-console";
import { EntityCoreChat } from "./entity-core-chat";

export function EntityCoreHome() {
  const [showResearchTools, setShowResearchTools] = useState(false);
  return (
    <div className="entity-core-home">
      <EntityCoreChat />
      <section className="entity-core-tools-toggle">
        <div>
          <strong>Research, science and specialist tools</strong>
          <p>Open the existing research intake, local document profiler, experience review, memory, skills and task ledger.</p>
        </div>
        <button type="button" className="btn" aria-expanded={showResearchTools}
          onClick={() => setShowResearchTools((current) => !current)}>
          {showResearchTools ? "Hide tools" : "Open tools"}
        </button>
      </section>
      {showResearchTools ? <AutonomousEntityConsole /> : null}
    </div>
  );
}
