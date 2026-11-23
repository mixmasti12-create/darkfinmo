import { useEffect, useState } from "react";

type PageId =
  | "overview"
  | "analysis"
  | "data-studio"
  | "ml-workbench"
  | "scientist-lab"
  | "markets"
  | "trading"
  | "council"
  | "paper"
  | "learning"
  | "portfolio"
  | "research"
  | "risk"
  | "settings";

type NavigationItem = { page: PageId; icon: string; label: string };

const workspaceItems: NavigationItem[] = [
  { page: "data-studio", icon: "▥", label: "Data Studio" },
  { page: "ml-workbench", icon: "⌁", label: "ML Workbench" },
  { page: "scientist-lab", icon: "✧", label: "Scientist Lab" },
  { page: "research", icon: "⌘", label: "Research Desk" },
  { page: "analysis", icon: "⌕", label: "One-Click Analysis" },
  { page: "markets", icon: "⌁", label: "Market Explorer" },
  { page: "trading", icon: "▥", label: "Trading Intelligence" },
  { page: "overview", icon: "◫", label: "Finance Overview" },
  { page: "council", icon: "◎", label: "Agent Council Preview" },
  { page: "paper", icon: "▤", label: "Paper Trading" },
  { page: "learning", icon: "⟳", label: "Learning Lab" },
];

const manageItems: NavigationItem[] = [
  { page: "portfolio", icon: "▦", label: "Portfolio Studio" },
  { page: "risk", icon: "◈", label: "Risk Center" },
  { page: "settings", icon: "⚙", label: "Settings" },
];

function NavigationGroup({ title, items, activePage }: {
  title: string;
  items: NavigationItem[];
  activePage: PageId;
}) {
  return (
    <div>
      <div className="navlabel">{title}</div>
      <nav className="nav" aria-label={title === "Workspace" ? "Main navigation" : "Manage navigation"}>
        {items.map((item) => (
          <button
            key={item.page}
            type="button"
            className={activePage === item.page ? "active" : undefined}
            data-page={item.page}
            aria-current={activePage === item.page ? "page" : undefined}
            onClick={() => document.dispatchEvent(new CustomEvent<string>("darkfinmo:navigate", { detail: item.page }))}
          >
            <span className="ico" aria-hidden="true">{item.icon}</span>{item.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

export function Navigation() {
  const [activePage, setActivePage] = useState<PageId>("data-studio");

  useEffect(() => {
    const onPageChanged = (event: Event) => {
      const page = (event as CustomEvent<unknown>).detail;
      if (typeof page === "string" && [...workspaceItems, ...manageItems].some((item) => item.page === page)) {
        setActivePage(page as PageId);
      }
    };
    document.addEventListener("darkfinmo:page-changed", onPageChanged);
    return () => document.removeEventListener("darkfinmo:page-changed", onPageChanged);
  }, []);

  return (
    <>
      <div className="brand">
        <div className="brandmark">D</div>
        <div><div className="brandname">DarkFinmo</div><div className="brandtag">AI scientist workspace</div></div>
      </div>
      <NavigationGroup title="Workspace" items={workspaceItems} activePage={activePage} />
      <NavigationGroup title="Manage" items={manageItems} activePage={activePage} />
      <div className="sidefoot">
        <div className="health">
          <div className="healthtop"><span className="dot" />Data connectors</div>
          <small id="apiHealthStatus">API status: checking…</small>
          <small id="marketApiStatus">Catalog: checking…</small>
          <small>Local data tools are available. Finance feeds require approval.</small>
        </div>
        <div className="tiny muted" style={{ padding: "0 9px" }}>Build 0.2 · Separate DarkFinmo workspace</div>
      </div>
    </>
  );
}
