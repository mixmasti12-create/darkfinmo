import { useEffect, useState } from "react";

type PageId =
  | "entity-core"
  | "data-studio"
  | "ml-workbench"
  | "scientist-lab"
  | "overview"
  | "mission-control"
  | "analysis"
  | "markets"
  | "trading"
  | "council"
  | "paper"
  | "learning"
  | "portfolio"
  | "research"
  | "risk"
  | "settings";

const PAGE_LABELS: Record<PageId, string> = {
  "entity-core": "Entity Core",
  "data-studio": "Data Studio",
  "ml-workbench": "ML Workbench",
  "scientist-lab": "Scientist Lab",
  overview: "Overview",
  "mission-control": "Mission Control",
  analysis: "One-Click Analysis",
  markets: "Stock Intelligence",
  trading: "Forecast Intelligence",
  council: "Agent Council",
  paper: "Paper Trading",
  learning: "Learning Lab",
  portfolio: "Portfolio Studio",
  research: "Research Desk",
  risk: "Risk Center",
  settings: "Settings",
};

export function BreadcrumbTitle() {
  const [activePage, setActivePage] = useState<PageId>("entity-core");

  useEffect(() => {
    const onPageChanged = (event: Event) => {
      const page = (event as CustomEvent<unknown>).detail;
      if (typeof page === "string" && Object.prototype.hasOwnProperty.call(PAGE_LABELS, page)) {
        setActivePage(page as PageId);
      }
    };

    document.addEventListener("darkfinmo:page-changed", onPageChanged);
    return () => document.removeEventListener("darkfinmo:page-changed", onPageChanged);
  }, []);

  return <>{PAGE_LABELS[activePage]}</>;
}
