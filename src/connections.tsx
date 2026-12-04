import { useCallback, useEffect, useState } from "react";
import { authConfigured, neonClient } from "./auth-client";
import {
  listUserConnectorAuditEvents,
  listUserConnectorLinks,
  type UserConnectorAuditEvent,
  type UserConnectorLinkRecord,
} from "./workspace-store";
import "./connections.css";

type ServerAuthStatus = "idle" | "checking" | "verified" | "not-configured" | "unavailable" | "signed-out" | "error";

type GithubRepository = {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string | null;
  description: string | null;
  updatedAt: string | null;
  url: string | null;
  installationAccount: string | null;
};

type RenderService = { id: string; name: string; type: string | null; region: string | null; branch: string | null; repo: string | null };

type GithubRepositoriesResponse = {
  repositories?: GithubRepository[];
  selected?: Array<{ id: number; fullName: string }>;
  truncated?: boolean;
};

function providerName(id: "github" | "render") {
  return id === "github" ? "GitHub" : "Render";
}

function connectionLabel(state: UserConnectorLinkRecord["connection_state"] | "missing") {
  switch (state) {
    case "connected_read_only": return "Connected · read only";
    case "connected_write_pending_approval": return "Connected · approval gated";
    case "pending_installation": return "Installation pending";
    case "revoked": return "Revoked";
    case "error": return "Connection error";
    case "not_connected":
    case "missing":
    default: return "Not connected";
  }
}

function authLabel(status: ServerAuthStatus) {
  switch (status) {
    case "checking": return "Checking";
    case "verified": return "Verified";
    case "not-configured": return "Server not configured";
    case "unavailable": return "Temporarily unavailable";
    case "signed-out": return "Sign in required";
    case "error": return "Could not verify";
    default: return "Not checked";
  }
}

function authTone(status: ServerAuthStatus) {
  return status === "verified" ? "is-ready"
    : status === "checking" ? "is-pending"
    : status === "idle" ? "is-muted"
    : "is-blocked";
}


export function Connections() {
  const [links, setLinks] = useState<UserConnectorLinkRecord[]>([]);
  const [events, setEvents] = useState<UserConnectorAuditEvent[]>([]);
  const [serverAuth, setServerAuth] = useState<ServerAuthStatus>("idle");
  const [githubOAuthAvailable, setGithubOAuthAvailable] = useState(false);
  const [connectingGithub, setConnectingGithub] = useState(false);
  const [availableGithubRepos, setAvailableGithubRepos] = useState<GithubRepository[]>([]);
  const [selectedGithubRepos, setSelectedGithubRepos] = useState<Array<{ id: number; fullName: string }>>([]);
  const [repositoriesLoading, setRepositoriesLoading] = useState(false);
  const [repositoryActionId, setRepositoryActionId] = useState<number | null>(null);
  const [repositoriesTruncated, setRepositoriesTruncated] = useState(false);
  const [renderConnectorAvailable, setRenderConnectorAvailable] = useState(false);
  const [renderWorkspaceId, setRenderWorkspaceId] = useState("");
  const [renderApiKey, setRenderApiKey] = useState("");
  const [renderServices, setRenderServices] = useState<RenderService[]>([]);
  const [selectedRenderServices, setSelectedRenderServices] = useState<string[]>([]);
  const [renderLoading, setRenderLoading] = useState(false);
  const [renderBusy, setRenderBusy] = useState(false);
  const [renderMessage, setRenderMessage] = useState("");
  const [repositoryMessage, setRepositoryMessage] = useState("");
  const [accountState, setAccountState] = useState<"unknown" | "signed-out" | "signed-in">("unknown");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Sign in to inspect your private connector registry.");
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!authConfigured || !neonClient) {
      setAccountState("signed-out");
      setServerAuth("not-configured");
      setGithubOAuthAvailable(false);
      setRenderConnectorAvailable(false);
      setRenderWorkspaceId("");
      setRenderApiKey("");
      setRenderServices([]);
      setSelectedRenderServices([]);
      setRenderMessage("");
      setLinks([]);
      setEvents([]);
      setAvailableGithubRepos([]);
      setSelectedGithubRepos([]);
      setRepositoryMessage("");
      setMessage("Account authentication and private storage are not configured on this deployment.");
      return;
    }

    setBusy(true);
    setServerAuth("checking");
    setMessage("");
    try {
      const session = await neonClient.auth.getSession();
      if (session.error || !session.data?.session || !session.data?.user) {
        setAccountState("signed-out");
        setServerAuth("signed-out");
        setGithubOAuthAvailable(false);
        setRenderConnectorAvailable(false);
        setRenderWorkspaceId("");
        setRenderApiKey("");
        setRenderServices([]);
        setSelectedRenderServices([]);
        setRenderMessage("");
        setLinks([]);
        setEvents([]);
        setAvailableGithubRepos([]);
        setSelectedGithubRepos([]);
        setRepositoryMessage("");
        setMessage("Sign in to view connection records. Connector records are private to the signed-in account.");
        return;
      }

      setAccountState("signed-in");
      const accessToken = await neonClient.auth.getJWTToken();
      if (typeof accessToken === "string" && accessToken.length > 0) {
        try {
          const response = await fetch("/api/v1/connectors/status", {
            method: "GET",
            headers: { authorization: "Bearer " + accessToken, accept: "application/json" },
            cache: "no-store",
          });
          if (response.ok) {
            const status = await response.json() as { authentication?: string; githubOAuthAvailable?: boolean; renderConnectorAvailable?: boolean };
            setServerAuth(status.authentication === "verified" ? "verified" : "error");
            setGithubOAuthAvailable(status.githubOAuthAvailable === true);
            setRenderConnectorAvailable(status.renderConnectorAvailable === true);
          } else if (response.status === 503) {
            const body = await response.json().catch(() => ({})) as { error?: string };
            setServerAuth(body.error === "connector_auth_not_configured" ? "not-configured" : "unavailable");
            setGithubOAuthAvailable(false);
            setRenderConnectorAvailable(false);
          } else if (response.status === 401) {
            setServerAuth("signed-out");
            setGithubOAuthAvailable(false);
            setRenderConnectorAvailable(false);
          } else {
            setServerAuth("error");
            setGithubOAuthAvailable(false);
            setRenderConnectorAvailable(false);
          }
        } catch {
          setServerAuth("unavailable");
          setGithubOAuthAvailable(false);
          setRenderConnectorAvailable(false);
        }
      } else {
        setServerAuth("error");
        setGithubOAuthAvailable(false);
        setRenderConnectorAvailable(false);
      }

      const [registry, audit] = await Promise.all([
        listUserConnectorLinks(),
        listUserConnectorAuditEvents(30),
      ]);
      setLinks(registry);
      setEvents(audit);
      const githubConnected = registry.some((link) =>
        link.connector_id === "github" && link.connection_state === "connected_read_only",
      );
      if (githubConnected && typeof accessToken === "string" && accessToken) {
        setRepositoriesLoading(true);
        try {
          const response = await fetch("/api/v1/connectors/github/repositories", {
            method: "GET",
            headers: { authorization: "Bearer " + accessToken, accept: "application/json" },
            cache: "no-store",
          });
          const data = await response.json().catch(() => ({})) as GithubRepositoriesResponse & { message?: string };
          if (!response.ok) throw new Error(data.message || "GitHub repositories could not be loaded.");
          setAvailableGithubRepos(Array.isArray(data.repositories) ? data.repositories : []);
          setSelectedGithubRepos(Array.isArray(data.selected) ? data.selected : []);
          setRepositoriesTruncated(data.truncated === true);
          setRepositoryMessage("");
        } catch (error) {
          setAvailableGithubRepos([]);
          setSelectedGithubRepos([]);
          setRepositoriesTruncated(false);
          setRepositoryMessage(error instanceof Error ? error.message : "GitHub repository access is unavailable.");
        } finally {
          setRepositoriesLoading(false);
        }
      } else {
        setAvailableGithubRepos([]);
        setSelectedGithubRepos([]);
        setRepositoriesTruncated(false);
        setRepositoryMessage("");
      }

      const renderConnected = renderConnectorAvailable && registry.some((link) =>
        link.connector_id === "render" && link.connection_state === "connected_read_only",
      );
      if (renderConnected && typeof accessToken === "string" && accessToken) {
        setRenderLoading(true);
        try {
          const response = await fetch("/api/v1/connectors/render/services", {
            method: "GET",
            headers: { authorization: "Bearer " + accessToken, accept: "application/json" },
            cache: "no-store",
          });
          const data = await response.json().catch(() => ({})) as { services?: RenderService[]; selected?: string[]; message?: string };
          if (!response.ok) throw new Error(data.message || "Render services could not be loaded.");
          setRenderServices(Array.isArray(data.services) ? data.services : []);
          setSelectedRenderServices(Array.isArray(data.selected) ? data.selected : []);
          setRenderMessage("");
        } catch (error) {
          setRenderServices([]);
          setSelectedRenderServices([]);
          setRenderMessage(error instanceof Error ? error.message : "Render service access is unavailable.");
        } finally {
          setRenderLoading(false);
        }
      } else {
        setRenderServices([]);
        setSelectedRenderServices([]);
      }
      setMessage("Registry and audit history loaded under the active account session.");
      setRefreshedAt(new Date().toISOString());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Connection information could not be loaded.");
      setLinks([]);
      setEvents([]);
      setAvailableGithubRepos([]);
      setSelectedGithubRepos([]);
      setRepositoriesTruncated(false);
      setRepositoryMessage("");
      setGithubOAuthAvailable(false);
      setRenderConnectorAvailable(false);
      setRenderServices([]);
      setSelectedRenderServices([]);
      setServerAuth("error");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onSignedIn = () => { void refresh(); };
    const onSignedOut = () => {
      setAccountState("signed-out");
      setServerAuth("signed-out");
      setGithubOAuthAvailable(false);
      setRenderConnectorAvailable(false);
      setRenderServices([]);
      setSelectedRenderServices([]);
      setRenderMessage("");
      setRenderApiKey("");
      setLinks([]);
      setEvents([]);
      setAvailableGithubRepos([]);
      setSelectedGithubRepos([]);
      setRepositoriesTruncated(false);
      setRepositoryMessage("");
      setRefreshedAt(null);
      setMessage("Signed out. Private connector state has been cleared from this view.");
    };
    document.addEventListener("darkfinmo:account-signed-in", onSignedIn);
    document.addEventListener("darkfinmo:account-signed-out", onSignedOut);
    return () => {
      document.removeEventListener("darkfinmo:account-signed-in", onSignedIn);
      document.removeEventListener("darkfinmo:account-signed-out", onSignedOut);
    };
  }, [refresh]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("connector") !== "github") return;
    const status = params.get("status");
    setMessage(status === "connected"
      ? "GitHub account connected with read-only access. Select repositories before using repository skills."
      : "GitHub connection did not complete. No repository access was enabled.");
    void refresh().then(() => window.dispatchEvent(new Event("darkfinmo:connector-scope-changed")));
    params.delete("connector");
    params.delete("status");
    const query = params.toString();
    const cleaned = window.location.pathname + (query ? "?" + query : "") + window.location.hash;
    window.history.replaceState({}, "", cleaned);
  }, [refresh]);

  const beginGithubConnection = useCallback(async () => {
    if (!authConfigured || !neonClient || !githubOAuthAvailable || serverAuth !== "verified") {
      setMessage("GitHub connection is not configured or the DarkFinMo account session is not verified.");
      return;
    }
    setConnectingGithub(true);
    setMessage("Preparing the secure GitHub authorization flow…");
    try {
      const session = await neonClient.auth.getSession();
      const accessToken = !session.error ? await neonClient.auth.getJWTToken() : null;
      if (session.error || typeof accessToken !== "string" || !accessToken) {
        setServerAuth("signed-out");
        setMessage("Sign in again before connecting GitHub.");
        return;
      }
      const response = await fetch("/api/v1/connectors/github/oauth/start", {
        method: "POST",
        headers: {
          authorization: "Bearer " + accessToken,
          accept: "application/json",
          "content-type": "application/json",
        },
        cache: "no-store",
        body: "{}",
      });
      const body = await response.json().catch(() => ({})) as { authorizationUrl?: string; message?: string };
      if (!response.ok || typeof body.authorizationUrl !== "string") {
        throw new Error(typeof body.message === "string" ? body.message : "GitHub authorization could not be started.");
      }
      const target = new URL(body.authorizationUrl);
      if (target.origin !== "https://github.com" || target.pathname !== "/login/oauth/authorize") {
        throw new Error("The server returned an unsafe GitHub authorization destination.");
      }
      window.location.assign(target.toString());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "GitHub authorization could not be started.");
    } finally {
      setConnectingGithub(false);
    }
  }, [githubOAuthAvailable, serverAuth]);

  const updateGithubRepositoryScope = useCallback(async (repositoryId: number, selected: boolean) => {
    if (!authConfigured || !neonClient || serverAuth !== "verified") return;
    setRepositoryActionId(repositoryId);
    setRepositoryMessage(selected ? "Removing repository access…" : "Adding repository to the read-only scope…");
    try {
      const session = await neonClient.auth.getSession();
      const accessToken = !session.error ? await neonClient.auth.getJWTToken() : null;
      if (session.error || typeof accessToken !== "string" || !accessToken) {
        throw new Error("Sign in again before changing repository access.");
      }
      const response = await fetch(selected
        ? "/api/v1/connectors/github/repositories/revoke"
        : "/api/v1/connectors/github/repositories/select", {
        method: "POST",
        headers: {
          authorization: "Bearer " + accessToken,
          accept: "application/json",
          "content-type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({ repositoryId }),
      });
      const data = await response.json().catch(() => ({})) as { message?: string };
      if (!response.ok) throw new Error(data.message || "Repository access could not be updated.");
      setRepositoryMessage(selected ? "Repository access removed." : "Repository added with read-only access.");
      await refresh();
      window.dispatchEvent(new Event("darkfinmo:connector-scope-changed"));
    } catch (error) {
      setRepositoryMessage(error instanceof Error ? error.message : "Repository access could not be updated.");
    } finally {
      setRepositoryActionId(null);
    }
  }, [refresh, serverAuth]);

  const connectRender = useCallback(async () => {
    if (!authConfigured || !neonClient || !renderConnectorAvailable || serverAuth !== "verified") {
      setRenderMessage("Render connector storage or account verification is unavailable.");
      return;
    }
    setRenderBusy(true);
    setRenderMessage("Validating the Render workspace key…");
    try {
      const session = await neonClient.auth.getSession();
      const accessToken = !session.error ? await neonClient.auth.getJWTToken() : null;
      if (session.error || typeof accessToken !== "string" || !accessToken) throw new Error("Sign in again before connecting Render.");
      const response = await fetch("/api/v1/connectors/render/connect", {
        method: "POST",
        headers: { authorization: "Bearer " + accessToken, accept: "application/json", "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ workspaceId: renderWorkspaceId.trim(), apiKey: renderApiKey }),
      });
      const data = await response.json().catch(() => ({})) as { message?: string; note?: string };
      if (!response.ok) throw new Error(data.message || "Render connection could not be validated.");
      setRenderApiKey("");
      setRenderMessage(data.note || "Render workspace connected. Select services explicitly.");
      await refresh();
      window.dispatchEvent(new Event("darkfinmo:connector-scope-changed"));
    } catch (error) {
      setRenderMessage(error instanceof Error ? error.message : "Render connection failed.");
    } finally {
      setRenderBusy(false);
    }
  }, [refresh, renderApiKey, renderConnectorAvailable, renderWorkspaceId, serverAuth]);

  const updateRenderScope = useCallback(async (serviceId: string, selected: boolean) => {
    if (!authConfigured || !neonClient || serverAuth !== "verified") return;
    setRenderBusy(true);
    const next = selected ? selectedRenderServices.filter((id) => id !== serviceId) : [...selectedRenderServices, serviceId];
    try {
      const session = await neonClient.auth.getSession();
      const accessToken = !session.error ? await neonClient.auth.getJWTToken() : null;
      if (session.error || typeof accessToken !== "string" || !accessToken) throw new Error("Sign in again before changing Render service access.");
      const response = await fetch("/api/v1/connectors/render/services/select", {
        method: "POST",
        headers: { authorization: "Bearer " + accessToken, accept: "application/json", "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ serviceIds: next }),
      });
      const data = await response.json().catch(() => ({})) as { message?: string };
      if (!response.ok) throw new Error(data.message || "Render service selection could not be updated.");
      setSelectedRenderServices(next);
      setRenderMessage("Render service scope updated.");
      window.dispatchEvent(new Event("darkfinmo:connector-scope-changed"));
    } catch (error) {
      setRenderMessage(error instanceof Error ? error.message : "Render service scope could not be updated.");
    } finally {
      setRenderBusy(false);
    }
  }, [selectedRenderServices, serverAuth]);

  const disconnectRender = useCallback(async () => {
    if (!authConfigured || !neonClient || serverAuth !== "verified") return;
    setRenderBusy(true);
    try {
      const session = await neonClient.auth.getSession();
      const accessToken = !session.error ? await neonClient.auth.getJWTToken() : null;
      if (session.error || typeof accessToken !== "string" || !accessToken) throw new Error("Sign in again before disconnecting Render.");
      const response = await fetch("/api/v1/connectors/render/disconnect", {
        method: "POST",
        headers: { authorization: "Bearer " + accessToken, accept: "application/json", "content-type": "application/json" },
        cache: "no-store",
        body: "{}",
      });
      const data = await response.json().catch(() => ({})) as { message?: string };
      if (!response.ok) throw new Error(data.message || "Render could not be disconnected.");
      setRenderApiKey("");
      setRenderServices([]);
      setSelectedRenderServices([]);
      setRenderMessage("Render disconnected and the encrypted credential deleted.");
      await refresh();
      window.dispatchEvent(new Event("darkfinmo:connector-scope-changed"));
    } catch (error) {
      setRenderMessage(error instanceof Error ? error.message : "Render could not be disconnected.");
    } finally {
      setRenderBusy(false);
    }
  }, [refresh, serverAuth]);

  const linkFor = (id: "github" | "render") => links.find((link) => link.connector_id === id);
  const githubLink = linkFor("github");
  const renderLink = linkFor("render");
  const githubConnected = githubOAuthAvailable && githubLink?.connection_state === "connected_read_only";
  const renderConnected = renderConnectorAvailable && renderLink?.connection_state === "connected_read_only";
  const githubStatusLabel = githubOAuthAvailable
    ? connectionLabel(githubLink?.connection_state ?? "missing")
    : "Not configured";
  const renderStatusLabel = renderConnectorAvailable
    ? connectionLabel(renderLink?.connection_state ?? "missing")
    : "Not configured";
  const connectedCount = (githubConnected ? 1 : 0) + (renderConnected ? 1 : 0);

  return (
    <section className="connections-workspace" aria-labelledby="connections-title">
      <header className="connections-heading">
        <div>
          <div className="eyebrow">Entity Core · integrations</div>
          <h1 id="connections-title">Connections</h1>
          <p>Connect services to the shared assistant through user-scoped permissions. Provider actions stay unavailable until their secure adapters are commissioned.</p>
        </div>
        <button className="btn" type="button" onClick={() => void refresh()} disabled={busy}>
          {busy ? "Refreshing…" : "Refresh status"}
        </button>
      </header>

      <div className="connections-summary" aria-live="polite">
        <div className="connections-summary-main">
          <span className={"connections-indicator " + authTone(serverAuth)} />
          <div>
            <strong>DarkFinMo server verification</strong>
            <small>{authLabel(serverAuth)} · {accountState === "signed-in" ? "Account signed in" : accountState === "signed-out" ? "No active account" : "Account status unknown"}</small>
          </div>
        </div>
        <div className="connections-summary-meta">
          <strong>{connectedCount} connected</strong>
          <small>{links.length} registry record(s)</small>
        </div>
      </div>

      <div className="connections-grid">
        <article className="connections-provider">
          <div className="connections-provider-head">
            <div className="connections-provider-mark" aria-hidden="true">GH</div>
            <div>
              <h2>GitHub</h2>
              <p>Repository review and coding context</p>
            </div>
            <span className={"connections-state " + (githubConnected ? "is-ready" : "is-blocked")}>
              {githubStatusLabel}
            </span>
          </div>
          <div className="connections-provider-body">
            <div><span>Permission model</span><strong>Selected repositories · read only</strong></div>
            <div><span>Available after setup</span><strong>Files, branches, pull requests and CI checks</strong></div>
            <div><span>Write access</span><strong>Off · separate approval required</strong></div>
            {githubConnected && githubLink?.provider_label ? <div><span>Connected account</span><strong>{githubLink.provider_label}</strong></div> : null}
            <p className="connections-notice">Repository inspection is restricted to repositories you explicitly select below. GitHub tokens stay on the server and are never placed in chat or browser storage.</p>
            <button
              className="btn"
              type="button"
              onClick={() => void beginGithubConnection()}
              disabled={!githubOAuthAvailable || serverAuth !== "verified" || connectingGithub}
              title={!githubOAuthAvailable ? "GitHub App OAuth, encrypted credential storage and the restricted connector database must be configured on the server." : "Start secure GitHub App user authorization"}
            >
              {connectingGithub ? "Opening GitHub…" : githubOAuthAvailable ? "Connect GitHub" : "Connect GitHub · unavailable"}
            </button>
          </div>
        </article>

        <article className="connections-provider">
          <div className="connections-provider-head">
            <div className="connections-provider-mark render-mark" aria-hidden="true">R</div>
            <div>
              <h2>Render</h2>
              <p>Service diagnostics and deployment history</p>
            </div>
            <span className={"connections-state " + (renderConnected ? "is-ready" : "is-blocked")}>{renderStatusLabel}</span>
          </div>
          <div className="connections-provider-body">
            <div><span>Permission model</span><strong>One selected workspace · read only</strong></div>
            <div><span>Available after setup</span><strong>Services, deploy history, logs and health</strong></div>
            <div><span>Write access</span><strong>Off · deploy/restart disabled</strong></div>
            {renderConnected && renderLink?.provider_label ? <div><span>Connected workspace</span><strong>{renderLink.provider_label}</strong></div> : null}
            <p className="connections-notice">Use a custom Render API key scoped to this workspace. Do not use the broad “Read only” preset: it may expose environment variables and other secrets. Grant only service, deploy and monitoring reads; leave all secret-bearing and write permissions disabled. The key is submitted directly to the secure connector endpoint and never stored in chat or browser storage.</p>
            {renderConnected ? (
              <button className="btn" type="button" disabled={renderBusy} onClick={() => void disconnectRender()}>
                {renderBusy ? "Working…" : "Disconnect Render"}
              </button>
            ) : (
              <form className="render-credential-form" onSubmit={(event) => { event.preventDefault(); void connectRender(); }}>
                <label>Render workspace ID
                  <input value={renderWorkspaceId} onChange={(event) => setRenderWorkspaceId(event.target.value)} placeholder="tea-…" autoComplete="off" required />
                </label>
                <label>Custom read-only API key
                  <input type="password" value={renderApiKey} onChange={(event) => setRenderApiKey(event.target.value)} placeholder="Paste key here (not in chat)" autoComplete="new-password" required />
                </label>
                <button className="btn" type="submit" disabled={!renderConnectorAvailable || serverAuth !== "verified" || renderBusy || !renderWorkspaceId.trim() || !renderApiKey}>
                  {renderBusy ? "Validating…" : renderConnectorAvailable ? "Connect Render · read only" : "Render connector unavailable"}
                </button>
              </form>
            )}
            {renderMessage ? <p className="connections-feedback" role="status">{renderMessage}</p> : null}
          </div>
        </article>
      </div>

      <section className="connections-detail" aria-labelledby="render-services-title">
        <div className="connections-section-heading">
          <div><h2 id="render-services-title">Render service access</h2><p>Select only the services the assistant may inspect. Diagnostics are read-only.</p></div>
          <span>{selectedRenderServices.length} selected</span>
        </div>
        {renderConnected ? (
          <>
            {renderLoading ? <p className="connections-empty">Loading services from the selected Render workspace…</p> : null}
            {renderServices.length ? (
              <div className="connections-registry">
                {renderServices.map((service) => {
                  const selected = selectedRenderServices.includes(service.id);
                  return (
                    <div className="connections-registry-row" key={service.id}>
                      <div><strong>{service.name || service.id}</strong><small>{service.type || "Service"}{service.region ? " · " + service.region : ""}{service.branch ? " · " + service.branch : ""}</small></div>
                      <span>{selected ? "Selected · read only" : "Not selected"}</span>
                      <button className="btn" type="button" disabled={renderBusy || renderLoading} onClick={() => void updateRenderScope(service.id, selected)}>
                        {selected ? "Remove" : "Select"}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : !renderLoading ? <p className="connections-empty">No services were returned for this workspace.</p> : null}
          </>
        ) : <p className="connections-empty">Connect a Render workspace to select services.</p>}
      </section>

      <section className="connections-detail" aria-labelledby="github-repositories-title">
        <div className="connections-section-heading">
          <div>
            <h2 id="github-repositories-title">GitHub repository access</h2>
            <p>Select only the repositories that the assistant may inspect. Access is read-only.</p>
          </div>
          <span>{selectedGithubRepos.length} selected</span>
        </div>
        {githubConnected ? (
          <>
            {repositoriesLoading ? <p className="connections-empty">Loading repositories available to the authorized GitHub App…</p> : null}
            {repositoryMessage ? <p className="connections-feedback" role="status">{repositoryMessage}</p> : null}
            {repositoriesTruncated ? <p className="connections-footnote">The list is bounded to the first 20 App installations and 500 repositories. Review GitHub App installations for any additional repositories.</p> : null}
            {availableGithubRepos.length ? (
              <div className="connections-registry">
                {availableGithubRepos.map((repository) => {
                  const selected = selectedGithubRepos.some((item) => item.id === repository.id);
                  return (
                    <div className="connections-registry-row" key={repository.id}>
                      <div>
                        <strong>{repository.fullName}</strong>
                        <small>{repository.private ? "Private" : "Public"}{repository.defaultBranch ? " · " + repository.defaultBranch : ""}{repository.installationAccount ? " · App install " + repository.installationAccount : ""}</small>
                      </div>
                      <span>{selected ? "Selected · read only" : "Not selected"}</span>
                      <button
                        className="btn"
                        type="button"
                        disabled={repositoryActionId !== null || repositoriesLoading}
                        onClick={() => void updateGithubRepositoryScope(repository.id, selected)}
                      >
                        {repositoryActionId === repository.id ? "Updating…" : selected ? "Remove" : "Select"}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : !repositoriesLoading ? (
              <p className="connections-empty">No repositories are available to both this GitHub user and the installed DarkFinMo App. Check the App installation's repository selection.</p>
            ) : null}
          </>
        ) : (
          <p className="connections-empty">{githubLink?.connection_state === "connected_read_only" && !githubOAuthAvailable
            ? "A previous GitHub connection record exists, but the server-side OAuth, encrypted vault or connector database is not ready. No repository access is available."
            : "Connect GitHub first. Repository selection appears only after the signed-in GitHub account is verified."}</p>
        )}
      </section>

      <section className="connections-detail">
        <div className="connections-section-heading">
          <div><h2>Account connection registry</h2><p>Metadata only; no access tokens or credential values are stored in this registry.</p></div>
          <span>{links.length} record(s)</span>
        </div>
        {links.length ? (
          <div className="connections-registry">
            {links.map((link) => (
              <div className="connections-registry-row" key={link.id}>
                <div><strong>{providerName(link.connector_id)}</strong><small>{link.provider_account_id || link.provider_label || "Provider identity not supplied"}</small></div>
                <span>{connectionLabel(link.connection_state)}</span>
                <small>{link.last_verified_at ? "Verified " + new Date(link.last_verified_at).toLocaleString() : "Not verified"}</small>
              </div>
            ))}
          </div>
        ) : <p className="connections-empty">No provider installation records are attached to this account yet.</p>}
      </section>

      <section className="connections-detail">
        <div className="connections-section-heading">
          <div><h2>Recent connector activity</h2><p>Append-only account activity. Secret values and authorization headers are excluded.</p></div>
          <span>{events.length} event(s)</span>
        </div>
        {events.length ? (
          <div className="connections-audit-list">
            {events.slice(0, 20).map((event) => (
              <div className="connections-audit-row" key={event.id}>
                <div><strong>{providerName(event.connector_id)} · {event.event_type.split("_").join(" ")}</strong><small>{event.action_summary}</small></div>
                <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time>
              </div>
            ))}
          </div>
        ) : <p className="connections-empty">No connection activity recorded.</p>}
      </section>

      <p className="connections-feedback" role="status" aria-live="polite">{message}{refreshedAt ? " Last refreshed " + new Date(refreshedAt).toLocaleTimeString() + "." : ""}</p>
      <p className="connections-footnote">Current GitHub CI access and the Render hosting configuration are separate from per-user product connections. Linking a repository or workspace here will not change the production deployment source or deploy a release.</p>
    </section>
  );
}
