import { useEffect, useRef, useState, type FormEvent } from "react";
import { authConfigured, neonClient } from "./auth-client";
import { exportPrivateAccountData } from "./workspace-store";
import { assertAuthenticatedUserId } from "./account-session-guard.mjs";
import "./account-panel.css";

type AuthUser = { id: string; email: string; name?: string | null };
type UserProfile = { user_id: string; display_name: string | null };

export function AccountPanel() {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [user, setUser] = useState<AuthUser | null>(null);
  const userRef = useRef<AuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let checking = false;

    async function reconcileSession() {
      if (!neonClient || checking || document.visibilityState === "hidden") return;
      checking = true;
      try {
        const result = await neonClient.auth.getSession();
        if (!active) return;
        if (result.error) {
          setError("Unable to verify the account session. Private workspace actions will remain protected until the session can be checked.");
          return;
        }

        const current = result.data?.session && result.data?.user
          ? result.data.user as AuthUser
          : null;
        const previous = userRef.current;

        if (!current) {
          if (previous) {
            userRef.current = null;
            setUser(null);
            setProfile(null);
            setPassword("");
            document.dispatchEvent(new Event("darkfinmo:account-signed-out"));
          }
          return;
        }

        if (previous?.id !== current.id) {
          if (previous) document.dispatchEvent(new Event("darkfinmo:account-signed-out"));
          userRef.current = current;
          setUser(current);
          setProfile(null);
          document.dispatchEvent(new Event("darkfinmo:account-signed-in"));
          await loadProfile(current, current.name ?? "");
        }
      } catch {
        if (active) setError("Unable to restore or verify the account session. Please sign in again.");
      } finally {
        checking = false;
      }
    }

    void reconcileSession();
    window.addEventListener("focus", reconcileSession);
    document.addEventListener("visibilitychange", reconcileSession);
    return () => {
      active = false;
      window.removeEventListener("focus", reconcileSession);
      document.removeEventListener("visibilitychange", reconcileSession);
    };
  }, []);

  async function loadProfile(current: AuthUser, preferredName: string) {
    const client = neonClient;
    if (!client) return false;
    await assertAuthenticatedUserId(client, current.id);
    if (userRef.current?.id !== current.id) return false;
    const selected = await client.from("user_profiles").select("user_id,display_name").limit(1);
    await assertAuthenticatedUserId(client, current.id);
    if (userRef.current?.id !== current.id) return false;
    if (selected.error) {
      setProfile(null);
      setError("Signed in, but the private profile could not be loaded. Check the database policy configuration.");
      return false;
    }
    const rows = (selected.data ?? []) as UserProfile[];
    if (rows.length > 0) {
      setProfile(rows[0]);
      return true;
    }
    // Recheck the account immediately before the write; a tab may have changed
    // its shared Neon session while the profile read was in flight.
    await assertAuthenticatedUserId(client, current.id);
    if (userRef.current?.id !== current.id) return false;
    // Neon Data API rejects limit/offset parameters on its write request.
    const inserted = await client.from("user_profiles")
      .insert({ display_name: preferredName || current.name || current.email.split("@")[0] })
      .select("user_id,display_name");
    await assertAuthenticatedUserId(client, current.id);
    if (userRef.current?.id !== current.id) return false;
    if (inserted.error) {
      setProfile(null);
      setError("Signed in, but the private profile could not be saved. Please retry.");
      return false;
    }
    const created = (inserted.data ?? []) as UserProfile[];
    setProfile(created[0] ?? null);
    return true;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!neonClient || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = mode === "sign-up"
        ? await neonClient.auth.signUp.email({
            name: displayName.trim(),
            email: email.trim(),
            password,
          })
        : await neonClient.auth.signIn.email({
            email: email.trim(),
            password,
          });
      if (result.error) {
        setError(result.error.message || "Account request failed. Please check your details and try again.");
        return;
      }
      const sessionResult = await neonClient.auth.getSession();
      if (sessionResult.error || !sessionResult.data?.session || !sessionResult.data?.user) {
        setError("The account request completed, but no active session was returned. Please try signing in.");
        return;
      }
      const current = sessionResult.data.user as AuthUser;
      userRef.current = current;
      setUser(current);
      document.dispatchEvent(new Event("darkfinmo:account-signed-in"));
      const profileOk = await loadProfile(current, displayName.trim());
      if (profileOk) setNotice(mode === "sign-up" ? "Account created and private profile saved." : "Signed in; private profile loaded.");
      setPassword("");
    } catch (caught) {
      if (import.meta.env.VITE_DARKFINMO_AUTH_E2E_DEBUG === "true") {
        console.error(
          "[darkfinmo-auth-e2e-debug]",
          caught instanceof Error ? caught.stack || caught.message : String(caught),
        );
      }
      setError("The authentication service could not be reached. No demo account was assumed.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadAccountData() {
    if (!user || exportBusy) return;
    setExportBusy(true);
    setError("");
    setNotice("Preparing a private account-data export…");
    const requestingUserId = user.id;
    try {
      const archive = await exportPrivateAccountData(requestingUserId);
      if (!neonClient) throw new Error("Account storage is not configured on this deployment.");
      await assertAuthenticatedUserId(neonClient, requestingUserId);
      if (userRef.current?.id !== requestingUserId) {
        throw new Error("The signed-in account changed during this operation. Nothing was downloaded. Sign in again and retry.");
      }
      const json = JSON.stringify(archive, null, 2);
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "darkfinmo-account-data-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      const totalRecords = Object.values(archive.recordCounts).reduce((total, count) => total + count, 0);
      setNotice(
        "Account data export prepared: " + totalRecords + " record(s) across " +
        Object.keys(archive.recordCounts).length + " account tables. Store the JSON file somewhere safe.",
      );
    } catch (caught) {
      setNotice("");
      setError(caught instanceof Error ? caught.message : "The account data export could not be created.");
    } finally {
      setExportBusy(false);
    }
  }

  async function signOut() {
    if (!neonClient || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await neonClient.auth.signOut();
      if (result.error) {
        setError(result.error.message || "Sign out failed. Please retry.");
        return;
      }
      userRef.current = null;
      setUser(null);
      setProfile(null);
      document.dispatchEvent(new Event("darkfinmo:account-signed-out"));
      setPassword("");
      setNotice("Signed out. Account data remains stored privately in the database.");
    } catch {
      setError("Sign out could not be confirmed. Please retry before sharing this device.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="accountPanelHost">
      <button
        className="btn accountTrigger"
        id="accountButton"
        type="button"
        aria-expanded={open}
        aria-controls="accountPopover"
        onClick={() => { setOpen((value) => !value); setError(""); }}
      >
        {user ? `Account · ${user.name || user.email.split("@")[0]}` : "Sign in"}
      </button>
      {open && (
        <section className="accountPopover" id="accountPopover" role="dialog" aria-label="DarkFinmo account access" aria-modal="false">
          <div className="accountPopoverHead">
            <div>
              <strong>{user ? "Your account" : mode === "sign-up" ? "Create your account" : "Sign in to DarkFinmo"}</strong>
              <p>Secure identity · private profile storage</p>
            </div>
            <button type="button" className="iconbtn" aria-label="Close account panel" onClick={() => setOpen(false)}>×</button>
          </div>
          {!authConfigured || !neonClient ? (
            <div className="accountNotice" role="status">
              Account access is not configured on this deployment. No local demo login is provided.
            </div>
          ) : user ? (
            <div className="accountSignedIn">
              <p className="accountEmail">{user.email}</p>
              <div className="accountProfile" id="accountProfile" aria-live="polite">
                {profile ? `Private profile: ${profile.display_name || "Unnamed"}` : "Private profile not loaded"}
              </div>
              <p className="accountPrivacy">Only this authenticated account should be able to read or edit its profile.</p>
              <div className="accountExport">
                <button type="button" className="btn" onClick={() => void downloadAccountData()} disabled={busy || exportBusy}>
                  {exportBusy ? "Preparing export…" : "Download private account data"}
                </button>
                <p className="accountPrivacy">
                  Exports supported account-owned workspace, research, forecast and watchlist records. Credentials, active sessions, retired legacy ledger data and browser-local files are excluded. This portable JSON export is not a database backup and cannot be restored into the account yet.
                </p>
              </div>
              <button type="button" className="btn" onClick={() => void signOut()} disabled={busy || exportBusy}>
                {busy ? "Signing out…" : "Sign out"}
              </button>
            </div>
          ) : (
            <form className="accountForm" id="accountForm" onSubmit={(event) => void submit(event)}>
              {mode === "sign-up" && (
                <label>
                  Display name
                  <input id="accountName" name="name" autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} minLength={1} maxLength={80} required />
                </label>
              )}
              <label>
                Email address
                <input id="accountEmail" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required />
              </label>
              <label>
                Password
                <input id="accountPassword" name="password" type="password" autoComplete={mode === "sign-up" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={128} required />
              </label>
              <button className="btn primary" type="submit" disabled={busy}>
                {busy ? "Please wait…" : mode === "sign-up" ? "Create account" : "Sign in"}
              </button>
              <p className="accountModeSwitch">
                {mode === "sign-up" ? "Already registered?" : "New to DarkFinmo?"}{" "}
                <button type="button" className="accountTextButton" onClick={() => { setMode(mode === "sign-up" ? "sign-in" : "sign-up"); setError(""); setNotice(""); }}>
                  {mode === "sign-up" ? "Sign in" : "Create account"}
                </button>
              </p>
              <p className="accountTerms">Authentication is handled by Neon Auth. Never reuse a financial-services password for testing.</p>
            </form>
          )}
          {error && <p className="accountError" role="alert">{error}</p>}
          {notice && <p className="accountStatus" role="status" aria-live="polite">{notice}</p>}
        </section>
      )}
    </div>
  );
}
