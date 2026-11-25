import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { BreadcrumbTitle } from "./breadcrumb-title";
import { GlobalSearchFields } from "./global-search";
import { ThemeToggleLabel } from "./theme-toggle-label";
import { Navigation } from "./navigation";
import { AccountPanel } from "./account-panel";
import { AccountWatchlist } from "./account-watchlist";
import { DataStudio } from "./data-studio";
import { MLWorkbench } from "./ml-workbench";
import { ScientistLab } from "./scientist-lab";
import { ResearchDesk } from "./research-desk";
import { TradingIntelligence } from "./trading-intelligence";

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

const dataStudioHost = document.querySelector<HTMLElement>("#dataStudioMount");
if (!dataStudioHost) throw new Error("DarkFinmo Data Studio mount point #dataStudioMount is missing.");
const dataStudioRoot = createRoot(dataStudioHost);
flushSync(() => dataStudioRoot.render(<DataStudio />));

const mlWorkbenchHost = document.querySelector<HTMLElement>("#mlWorkbenchMount");
if (!mlWorkbenchHost) throw new Error("DarkFinmo ML Workbench mount point #mlWorkbenchMount is missing.");
const mlWorkbenchRoot = createRoot(mlWorkbenchHost);
flushSync(() => mlWorkbenchRoot.render(<MLWorkbench />));

const scientistLabHost = document.querySelector<HTMLElement>("#scientistLabMount");
if (!scientistLabHost) throw new Error("DarkFinMo Scientist Lab mount point #scientistLabMount is missing.");
const scientistLabRoot = createRoot(scientistLabHost);
flushSync(() => scientistLabRoot.render(<ScientistLab />));

const researchDeskHost = document.querySelector<HTMLElement>("#researchDeskMount");
if (!researchDeskHost) throw new Error("DarkFinmo Research Desk mount point #researchDeskMount is missing.");
const researchDeskRoot = createRoot(researchDeskHost);
flushSync(() => researchDeskRoot.render(<ResearchDesk />));

const accountWatchlistHost = document.querySelector<HTMLElement>("#accountWatchlistMount");
if (!accountWatchlistHost) throw new Error("DarkFinmo account watchlist mount point is missing.");
const accountWatchlistRoot = createRoot(accountWatchlistHost);
flushSync(() => accountWatchlistRoot.render(<AccountWatchlist />));

const tradingHost = document.querySelector<HTMLElement>("#tradingIntelligenceMount");
if (!tradingHost) throw new Error("DarkFinmo Trading Intelligence mount point is missing.");
const tradingRoot = createRoot(tradingHost);
flushSync(() => tradingRoot.render(<TradingIntelligence />));

document.dispatchEvent(new CustomEvent("darkfinmo:navigation-mounted"));
