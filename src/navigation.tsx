import { useEffect, useState } from "react";

type PageId =
  | "entity-core"
  | "overview"
  | "mission-control"
  | "data-studio"
  | "ml-workbench"
  | "scientist-lab"
  | "markets"
  | "trading"
  | "data-recovery"
  | "portfolio"
  | "research"
  | "risk"
  | "settings"
  | "connections";

type NavigationItem = { page: PageId; icon: string; label: string };

const workspaceItems: NavigationItem[] = [
  { page: "entity-core", icon: "✧", label: "Entity Core" },
  { page: "overview", icon: "⌂", label: "Overview" },
  { page: "mission-control", icon: "◉", label: "Mission Control" },
  { page: "markets", icon: "⌕", label: "Stock Intelligence" },
  { page: "trading", icon: "◷", label: "Forecast Intelligence" },
  { page: "research", icon: "≡", label: "Research Desk" },
];

const toolItems: NavigationItem[] = [
  { page: "data-studio", icon: "▦", label: "Data Studio" },
  { page: "ml-workbench", icon: "⌁", label: "ML Workbench" },
  { page: "scientist-lab", icon: "⌁", label: "Scientist Lab" },
  { page: "data-recovery", icon: "●", label: "Data Recovery" },
];

const manageItems: NavigationItem[] = [
  { page: "portfolio", icon: "▤", label: "Account Watchlist" },
  { page: "risk", icon: "◈", label: "Risk Calculator" },
  { page: "connections", icon: "⌘", label: "Connections" },
  { page: "settings", icon: "⚙", label: "Settings" },
];

function NavigationGroup({ title, items, activePage }: {
  title: string;
  items: NavigationItem[];
  activePage: PageId;
}) {
  return (
    <div className="navgroup">
      <div className="navlabel">{title}</div>
      <nav className="nav" aria-label={title === "Workspace" ? "Main navigation" : title + " navigation"}>
        {items.map((item) => (
          <button
            key={item.page}
            type="button"
            className={activePage === item.page ? "active" : undefined}
            data-page={item.page}
            aria-current={activePage === item.page ? "page" : undefined}
            onClick={() => document.dispatchEvent(new CustomEvent<string>("darkfinmo:navigate", { detail: item.page }))}
          >
            <span className="ico" aria-hidden="true">{item.icon}</span>
            <span className="navtext">{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

export function Navigation() {
  const [activePage, setActivePage] = useState<PageId>("entity-core");

  useEffect(() => {
    const onPageChanged = (event: Event) => {
      const page = (event as CustomEvent<unknown>).detail;
      if (typeof page === "string" && [...workspaceItems, ...toolItems, ...manageItems].some((item) => item.page === page)) {
        setActivePage(page as PageId);
      }
    };
    document.addEventListener("darkfinmo:page-changed", onPageChanged);
    return () => document.removeEventListener("darkfinmo:page-changed", onPageChanged);
  }, []);

  return (
    <>
      <div className="brand">
        <div className="brandmark" aria-hidden="true">D</div>
        <div className="brandcopy">
          <div className="brandname">DarkFinMo</div>
          <div className="brandtag">Research terminal</div>
        </div>
      </div>
      <NavigationGroup title="Workspace" items={workspaceItems} activePage={activePage} />
      <NavigationGroup title="Research tools" items={toolItems} activePage={activePage} />
      <NavigationGroup title="Manage" items={manageItems} activePage={activePage} />
      <div className="sidefoot">
        <div className="health">
          <div className="healthtop"><span className="dot" />Platform status</div>
          <small id="apiHealthStatus" role="status" aria-live="polite" aria-atomic="true">API status: checking…</small>
          <small id="marketApiStatus" role="status" aria-live="polite" aria-atomic="true">Market source: checking…</small>
          <small>Research tools available · live quotes and execution gated</small>
        </div>
        <div className="side-version">DARKFINMO <span>·</span> LOCAL-FIRST</div>
      </div>
    </>
  );
}
