import { useEffect, useRef, useState } from "react";

const diagnosticsEnabled = import.meta.env.VITE_ENABLE_DEVICE_DIAGNOSTICS === "true";
import { AutonomousEntityConsole } from "./autonomous-entity-console";
import { EntityCoreChat } from "./entity-core-chat";
import { EntityCoreDiagnostics } from "./entity-core-diagnostics";
import {
  getNativeDeviceRunnerStatus,
  isNativeDeviceRunnerAvailable,
  type NativeDeviceRunnerStatus,
} from "./device-runner-native";
import "./entity-core-home.css";

function NativeCompanionStatus() {
  const [status, setStatus] = useState<NativeDeviceRunnerStatus | null>(null);

  useEffect(() => {
    let active = true;
    if (!isNativeDeviceRunnerAvailable()) return () => { active = false; };
    void getNativeDeviceRunnerStatus().then((next) => {
      if (active) setStatus(next);
    }).catch(() => {
      if (active) setStatus(null);
    });
    return () => { active = false; };
  }, []);

  if (!status?.bridgeAvailable) return null;
  const deviceState = status.devicePaired
    ? (status.deviceOwnerMatches ? "Device paired to this account" : "Device account mismatch")
    : "Device pairing not configured";
  return (
    <section className="entity-core-native-status" aria-label="Android companion status">
      <div>
        <strong>DarkFinMo Android companion connected</strong>
        <p>Secure native bridge is ready. {deviceState}. {status.backgroundExecutionEnabled === true ? "Background execution enabled." : "Background execution is not enabled in this build."}</p>
      </div>
      <span>Foreground only</span>
    </section>
  );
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
      <NativeCompanionStatus />
      <EntityCoreChat />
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
      {showResearchTools ? <AutonomousEntityConsole /> : null}
      {diagnosticsEnabled ? <EntityCoreDiagnostics /> : null}
    </div>
  );
}
