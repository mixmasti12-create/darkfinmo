import { flushSync } from "react-dom";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BreadcrumbTitle } from "./breadcrumb-title";
import { GlobalSearchFields } from "./global-search";
import { ThemeToggleLabel } from "./theme-toggle-label";
import { Navigation } from "./navigation";
import { AccountPanel } from "./account-panel";
import { AccountWatchlist } from "./account-watchlist";

const Connections = lazy(() =>
  import("./connections").then((module) => ({ default: module.Connections })),
);

const DataStudio = lazy(() =>
  import("./data-studio").then((module) => ({ default: module.DataStudio })),
);
const MLWorkbench = lazy(() =>
  import("./ml-workbench").then((module) => ({ default: module.MLWorkbench })),
);
const EntityCoreHome = lazy(() =>
  import("./entity-core-home").then((module) => ({ default: module.EntityCoreHome })),
);
const ScientistLab = lazy(() =>
  import("./scientist-lab").then((module) => ({ default: module.ScientistLab })),
);
const ResearchDesk = lazy(() =>
  import("./research-desk").then((module) => ({ default: module.ResearchDesk })),
);
const MarketHistoryPanel = lazy(() =>
  import("./market-history-panel").then((module) => ({ default: module.MarketHistoryPanel })),
);
const TradingIntelligence = lazy(() =>
  import("./trading-intelligence").then((module) => ({ default: module.TradingIntelligence })),
);
const DataRecoveryConsole = lazy(() =>
  import("./data-recovery-console").then((module) => ({ default: module.DataRecoveryConsole })),
);
const MissionControl = lazy(() =>
  import("./mission-control").then((module) => ({ default: module.MissionControl })),
);

function LazyWorkspaceGate({ page, label, children }: {
  page: string;
  label: string;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(page === "entity-core" || page === "data-studio" || page === "scientist-lab");

  useEffect(() => {
    const onPageChanged = (event: Event) => {
      if ((event as CustomEvent<unknown>).detail === page) setOpened(true);
    };
    document.addEventListener("darkfinmo:page-changed", onPageChanged);
    return () => document.removeEventListener("darkfinmo:page-changed", onPageChanged);
  }, [page]);

  if (!opened) {
    return <div className="notice" role="status">Open {label} to load this workspace.</div>;
  }

  return (
    <Suspense fallback={<div className="notice" role="status" aria-live="polite">Loading {label}…</div>}>
      {children}
    </Suspense>
  );
}

const navigationHost = document.querySelector<HTMLElement>("#sidebar");
if (!navigationHost) throw new Error("DarkFinmo navigation mount point #sidebar is missing.");

const navigationRoot = createRoot(navigationHost);
flushSync(() => navigationRoot.render(<Navigation />));

const searchHost = document.querySelector<HTMLFormElement>("#globalSearch");
if (!searchHost) throw new Error("DarkFinmo global search form #globalSearch is missing.");

const searchRoot = createRoot(searchHost);
flushSync(() => searchRoot.render(<GlobalSearchFields />));

const breadcrumbHost = document.querySelector<HTMLElement>("#crumbTitle");
if (!breadcrumbHost) throw new Error("DarkFinmo breadcrumb mount point #crumbTitle is missing.");

const breadcrumbRoot = createRoot(breadcrumbHost);
flushSync(() => breadcrumbRoot.render(<BreadcrumbTitle />));

const themeHost = document.querySelector<HTMLButtonElement>("#themeBtn");
if (!themeHost) throw new Error("DarkFinmo theme toggle mount point #themeBtn is missing.");

const themeRoot = createRoot(themeHost);
flushSync(() => themeRoot.render(<ThemeToggleLabel />));

const accountHost = document.querySelector<HTMLElement>("#accountMount");
if (!accountHost) throw new Error("DarkFinmo account mount point #accountMount is missing.");
const accountRoot = createRoot(accountHost);
flushSync(() => accountRoot.render(<AccountPanel />));

const entityCoreHost = document.querySelector<HTMLElement>("#entityCoreMount");
if (!entityCoreHost) throw new Error("DarkFinmo Entity Core mount point #entityCoreMount is missing.");
const entityCoreRoot = createRoot(entityCoreHost);
flushSync(() => entityCoreRoot.render(<LazyWorkspaceGate page="entity-core" label="Entity Core"><EntityCoreHome /></LazyWorkspaceGate>));

const dataStudioHost = document.querySelector<HTMLElement>("#dataStudioMount");
if (!dataStudioHost) throw new Error("DarkFinmo Data Studio mount point #dataStudioMount is missing.");
const dataStudioRoot = createRoot(dataStudioHost);
flushSync(() => dataStudioRoot.render(<LazyWorkspaceGate page="data-studio" label="Data Studio"><DataStudio /></LazyWorkspaceGate>));

const mlWorkbenchHost = document.querySelector<HTMLElement>("#mlWorkbenchMount");
if (!mlWorkbenchHost) throw new Error("DarkFinmo ML Workbench mount point #mlWorkbenchMount is missing.");
const mlWorkbenchRoot = createRoot(mlWorkbenchHost);
flushSync(() => mlWorkbenchRoot.render(<LazyWorkspaceGate page="ml-workbench" label="ML Workbench"><MLWorkbench /></LazyWorkspaceGate>));

const scientistLabHost = document.querySelector<HTMLElement>("#scientistLabMount");
if (!scientistLabHost) throw new Error("DarkFinMo Scientist Lab mount point #scientistLabMount is missing.");
const scientistLabRoot = createRoot(scientistLabHost);
flushSync(() => scientistLabRoot.render(<LazyWorkspaceGate page="scientist-lab" label="Entity Core"><ScientistLab /></LazyWorkspaceGate>));

const researchDeskHost = document.querySelector<HTMLElement>("#researchDeskMount");
if (!researchDeskHost) throw new Error("DarkFinmo Research Desk mount point #researchDeskMount is missing.");
const researchDeskRoot = createRoot(researchDeskHost);
flushSync(() => researchDeskRoot.render(<LazyWorkspaceGate page="research" label="Research Desk"><ResearchDesk /></LazyWorkspaceGate>));

const accountWatchlistHost = document.querySelector<HTMLElement>("#accountWatchlistMount");
if (!accountWatchlistHost) throw new Error("DarkFinmo account watchlist mount point is missing.");
const accountWatchlistRoot = createRoot(accountWatchlistHost);
flushSync(() => accountWatchlistRoot.render(<AccountWatchlist />));

const tradingHost = document.querySelector<HTMLElement>("#tradingIntelligenceMount");
if (!tradingHost) throw new Error("DarkFinmo Trading Intelligence mount point is missing.");
const tradingRoot = createRoot(tradingHost);
flushSync(() => tradingRoot.render(<LazyWorkspaceGate page="trading" label="Forecast Intelligence"><TradingIntelligence /></LazyWorkspaceGate>));

const dataRecoveryHost = document.querySelector<HTMLElement>("#dataRecoveryMount");
if (!dataRecoveryHost) throw new Error("DarkFinMo data recovery mount point #dataRecoveryMount is missing.");
const dataRecoveryRoot = createRoot(dataRecoveryHost);
flushSync(() => dataRecoveryRoot.render(<LazyWorkspaceGate page="data-recovery" label="Data Recovery Core"><DataRecoveryConsole /></LazyWorkspaceGate>));

const marketResearchHost = document.querySelector<HTMLElement>("#page-markets");
if (!marketResearchHost) throw new Error("DarkFinMo Market Research mount point #page-markets is missing.");
const marketResearchRoot = createRoot(marketResearchHost);
flushSync(() => marketResearchRoot.render(<LazyWorkspaceGate page="markets" label="Stock Intelligence"><MarketHistoryPanel /></LazyWorkspaceGate>));

const missionControlHost = document.querySelector<HTMLElement>("#missionControlMount");
if (!missionControlHost) throw new Error("DarkFinMo Mission Control mount point #missionControlMount is missing.");
const missionControlRoot = createRoot(missionControlHost);
flushSync(() => missionControlRoot.render(<LazyWorkspaceGate page="mission-control" label="Mission Control"><MissionControl /></LazyWorkspaceGate>));

const connectionsHost = document.querySelector<HTMLElement>("#connectionsMount");
if (!connectionsHost) throw new Error("DarkFinMo Connections mount point #connectionsMount is missing.");
const connectionsRoot = createRoot(connectionsHost);
flushSync(() => connectionsRoot.render(<LazyWorkspaceGate page="connections" label="Connections"><Connections /></LazyWorkspaceGate>));

document.dispatchEvent(new CustomEvent("darkfinmo:navigation-mounted"));

// Start the bounded Agent OS while DarkFinMo is open. The runtime remains idle until
// the shared local model is already loaded and a matching agent assignment exists.
void import("./browser-agent-os/auto-runtime")
  .then(module => module.startBrowserAgentAutoRuntime())
  .catch(error => {
    const message = error instanceof Error ? error.message : "Agent runtime could not start.";
    document.dispatchEvent(new CustomEvent("darkfinmo:agent-auto-status", {
      detail: { enabled: false, state: "error", message: message.slice(0, 300) },
    }));
  });
