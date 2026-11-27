import { useEffect, useState } from "react";

type PageId =
  | "overview"
  | "data-studio"
  | "ml-workbench"
  | "scientist-lab"
  | "markets"
  | "trading"
  | "portfolio"
  | "research"
  | "risk"
  | "settings";

type NavigationItem = { page: PageId; icon: string; label: string };

const workspaceItems: NavigationItem[] = [
  { page: "overview", icon: "⌂", label: "Overview" },
  { page: "data-studio", icon: "▥", label: "Data Studio" },
  { page: "ml-workbench", icon: "⌁", label: "ML Workbench" },
  { page: "scientist-lab", icon: "✧", label: "Scientist Lab" },
  { page: "research", icon: "⌘", label: "Research Desk" },
  { page: "markets", icon: "↗", label: "Stock Intelligence" },
  { page: "trading", icon: "◈", label: "Forecast Intelligence" },
];

const manageItems: NavigationItem[] = [
  { page: "portfolio", icon: "▦", label: "Account Watchlist" },
  { page: "risk", icon: "◈", label: "Risk Calculator" },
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
  const [activePage, setActivePage] = useState<PageId>("overview");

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
        <div><div className="brandname">DarkFinMo</div><div className="brandtag">Research workspace</div></div>
      </div>
      <NavigationGroup title="Workspace" items={workspaceItems} activePage={activePage} />
      <NavigationGroup title="Manage" items={manageItems} activePage={activePage} />
      <div className="sidefoot">
        <div className="health">
          <div className="healthtop"><span className="dot" />Data &amp; research status</div>
          <small id="apiHealthStatus">API status: checking…</small>
          <small id="marketApiStatus">Market source: checking…</small>
          <small>User-imported data and source-linked research; live quotes remain disabled.</small>
        </div>
        <div className="tiny muted" style={{ padding: "0 9px" }}>DarkFinMo · Local-first research tools</div>
      </div>
    </>
  );
}
