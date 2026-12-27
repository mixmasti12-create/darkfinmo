import { useEffect, useState } from "react";
import darkFinMoAppIconUrl from "./darkfinmo-brand-icon.webp";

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

type NavigationItem = { page: PageId; icon: string; label: string; entityCoreSectionId?: "entity-memory-status" | "entity-skills-title" };

const workspaceItems: NavigationItem[] = [
  { page: "entity-core", icon: "✧", label: "Entity Core" },
  { page: "research", icon: "⌕", label: "Finance & News" },
  { page: "mission-control", icon: "◉", label: "Tasks & Activity" },
  { page: "entity-core", icon: "▤", label: "Knowledge & Memory", entityCoreSectionId: "entity-memory-status" },
  { page: "entity-core", icon: "⌁", label: "Skills & Models", entityCoreSectionId: "entity-skills-title" },
];

const manageItems: NavigationItem[] = [
  { page: "connections", icon: "⌘", label: "Connections" },
  { page: "settings", icon: "⚙", label: "Settings" },
];

const moreToolsItems: NavigationItem[] = [
  { page: "overview", icon: "⌂", label: "Legacy Overview" },
  { page: "markets", icon: "⌕", label: "Market Explorer" },
  { page: "trading", icon: "◷", label: "Forecast Intelligence" },
  { page: "data-studio", icon: "▦", label: "Data Studio" },
  { page: "ml-workbench", icon: "⌁", label: "ML Workbench" },
  { page: "scientist-lab", icon: "✦", label: "Scientist Lab" },
  { page: "data-recovery", icon: "●", label: "Data Recovery" },
  { page: "portfolio", icon: "▤", label: "Account Watchlist" },
  { page: "risk", icon: "◈", label: "Risk Calculator" },
];

function NavigationGroup({ title, items, activePage, activeSectionId, onSectionSelect }: {
  title: string;
  items: NavigationItem[];
  activePage: PageId;
  activeSectionId: NavigationItem["entityCoreSectionId"] | null;
  onSectionSelect: (sectionId: NavigationItem["entityCoreSectionId"] | null) => void;
}) {
  return (
    <div className="navgroup">
      <div className="navlabel">{title}</div>
      <nav className="nav" aria-label={title === "Workspace" ? "Main navigation" : title + " navigation"}>
        {items.map((item) => (
          <button
            key={item.entityCoreSectionId ?? item.page}
            type="button"
            className={activePage === item.page
              && (item.entityCoreSectionId ? activeSectionId === item.entityCoreSectionId : activeSectionId === null)
              ? "active" : undefined}
            data-page={item.page}
            aria-current={activePage === item.page
              && (item.entityCoreSectionId ? activeSectionId === item.entityCoreSectionId : activeSectionId === null)
              ? "page" : undefined}
            onClick={() => {
              onSectionSelect(item.entityCoreSectionId ?? null);
              document.dispatchEvent(new CustomEvent<string>("darkfinmo:navigate", { detail: item.page }));
              if (item.entityCoreSectionId) {
                document.dispatchEvent(new CustomEvent<string>("darkfinmo:entity-core-open-section", { detail: item.entityCoreSectionId }));
              }
            }}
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
  const [activeSectionId, setActiveSectionId] = useState<NavigationItem["entityCoreSectionId"] | null>(null);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);

  useEffect(() => {
    const onPageChanged = (event: Event) => {
      const page = (event as CustomEvent<unknown>).detail;
      const allItems = [...workspaceItems, ...manageItems, ...moreToolsItems];
      if (typeof page === "string" && allItems.some((item) => item.page === page)) {
        setActivePage(page as PageId);
        if (page !== "entity-core") setActiveSectionId(null);
        if (moreToolsItems.some((item) => item.page === page)) setMoreToolsOpen(true);
      }
    };
    document.addEventListener("darkfinmo:page-changed", onPageChanged);
    return () => document.removeEventListener("darkfinmo:page-changed", onPageChanged);
  }, []);

  return (
    <>
      <div className="brand">
        <div className="brandmark" aria-hidden="true" style={{ background: "transparent", boxShadow: "none", overflow: "hidden", borderRadius: "8px" }}>
          <img className="brandmark-image" src={darkFinMoAppIconUrl} alt="" width={38} height={38} />
        </div>
        <div className="brandcopy">
          <div className="brandname"><span>DarkFin</span><span className="brandname-accent">Mo</span></div>
          <div className="brandtag">Intelligent Finance OS</div>
        </div>
      </div>
      <NavigationGroup title="Workspace" items={workspaceItems} activePage={activePage}
        activeSectionId={activeSectionId} onSectionSelect={setActiveSectionId} />
      <div className="navgroup">
        <button
          type="button"
          className="nav-more-toggle"
          aria-expanded={moreToolsOpen}
          onClick={() => setMoreToolsOpen((open) => !open)}
        >
          <span>{moreToolsOpen ? "Hide more tools" : "More tools"}</span>
          <span aria-hidden="true">{moreToolsOpen ? "⌃" : "⌄"}</span>
        </button>
        {moreToolsOpen ? <NavigationGroup title="Additional tools" items={moreToolsItems} activePage={activePage}
          activeSectionId={activeSectionId} onSectionSelect={setActiveSectionId} /> : null}
      </div>
      <NavigationGroup title="Manage" items={manageItems} activePage={activePage}
        activeSectionId={activeSectionId} onSectionSelect={setActiveSectionId} />
      <div className="sidefoot">
        <div className="health">
          <div className="healthtop"><span className="dot" />Platform status</div>
          <small id="apiHealthStatus" role="status" aria-live="polite" aria-atomic="true">API status: checking…</small>
          <small id="marketApiStatus" role="status" aria-live="polite" aria-atomic="true">Market source: checking…</small>
          <small>Entity Core ready · specialist execution remains permission-gated</small>
        </div>
        <div className="side-version">DARKFINMO <span>·</span> LOCAL-FIRST</div>
      </div>
    </>
  );
}
