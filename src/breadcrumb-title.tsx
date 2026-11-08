import { useEffect, useState } from "react";

type PageId =
  | "overview"
  | "analysis"
  | "markets"
  | "council"
  | "paper"
  | "learning"
  | "data-studio"
  | "portfolio"
  | "research"
  | "risk"
  | "settings";

const PAGE_LABELS: Record<PageId, string> = {
  overview: "Command Center",
  analysis: "One-Click Analysis",
  markets: "Market Explorer",
  council: "Agent Council",
  paper: "Paper Trading",
  learning: "Learning Lab",
  "data-studio": "Data Studio",
  portfolio: "Portfolio Studio",
  research: "Research Desk",
  risk: "Risk Center",
  settings: "Settings",
};

export function BreadcrumbTitle() {
  const [activePage, setActivePage] = useState<PageId>("overview");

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
