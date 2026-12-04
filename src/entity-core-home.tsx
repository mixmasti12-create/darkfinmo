import { useEffect, useRef, useState } from "react";

const diagnosticsEnabled = import.meta.env.VITE_ENABLE_DEVICE_DIAGNOSTICS === "true";
import { AutonomousEntityConsole } from "./autonomous-entity-console";
import { EntityCoreChat } from "./entity-core-chat";
import { EntityCoreDiagnostics } from "./entity-core-diagnostics";
import {
  getNativeDeviceRunnerStatus,
  isNativeDeviceRunnerAvailable,
  pairNativeDeviceRunner,
  revokeNativeDeviceRunner,
  type NativeDeviceRunnerStatus,
} from "./device-runner-native";
import "./entity-core-home.css";

function NativeCompanionStatus() {
  const [status, setStatus] = useState<NativeDeviceRunnerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = async () => {
    const next = await getNativeDeviceRunnerStatus();
    setStatus(next);
    return next;
  };

  useEffect(() => {
    let active = true;
    if (!isNativeDeviceRunnerAvailable()) return () => { active = false; };
    void getNativeDeviceRunnerStatus().then((next) => {
      if (active) setStatus(next);
    }).catch((error) => {
      if (active) setMessage(error instanceof Error ? error.message : "Android companion status is unavailable.");
    });
    return () => { active = false; };
  }, []);

  const pair = async () => {
    setBusy(true);
    setMessage("");
    try {
      const next = await pairNativeDeviceRunner();
      setStatus(next);
      setMessage("This Android device is paired. Task execution is not enabled yet.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Device pairing failed.");
      try { await refresh(); } catch { /* Keep the last verified status on refresh failure. */ }
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    setMessage("");
    try {
      await revokeNativeDeviceRunner();
      const next = await refresh();
      setMessage(next.devicePaired
        ? "Device revocation was confirmed, but the local status still reports a paired device."
        : "Device access revoked and local credentials cleared.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Device revocation failed.");
    } finally {
      setBusy(false);
    }
  };

  if (!isNativeDeviceRunnerAvailable()) return null;
  const connected = status?.bridgeAvailable === true;
  const pairedToCurrentAccount = status?.devicePaired === true && status.deviceOwnerMatches === true;
  const accountMismatch = status?.devicePaired === true && status.deviceOwnerMatches !== true;
  const deviceState = status === null
    ? "Checking the secure Android bridge…"
    : !connected
      ? "The native bridge is unavailable."
      : pairedToCurrentAccount
        ? "Paired to the currently signed-in DarkFinMo account."
        : accountMismatch
          ? "This device is paired to a different account. Sign in to that account to revoke it before switching accounts."
          : "This Android device is not paired.";

  return (
    <section className="entity-core-native-status" aria-label="Android device runner">
      <div className="entity-core-native-copy">
        <strong>Android device runner</strong>
        <p>{deviceState}</p>
        <p>Pairing stores a device credential in Android Keystore. Background task execution is not enabled in this build.</p>
        {message ? <p className="entity-core-native-message" role="status">{message}</p> : null}
      </div>
      <div className="entity-core-native-actions">
        {pairedToCurrentAccount ? (
          <button type="button" className="btn btn-secondary" onClick={() => void revoke()} disabled={busy}>
            {busy ? "Revoking…" : "Revoke device"}
          </button>
        ) : accountMismatch ? (
          <span className="entity-core-native-blocked">Account confirmation required</span>
        ) : (
          <button type="button" className="btn" onClick={() => void pair()} disabled={busy || !connected || status === null}>
            {busy ? "Pairing…" : "Pair this Android device"}
          </button>
        )}
        <span>Foreground only</span>
      </div>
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
