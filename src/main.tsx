import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { BreadcrumbTitle } from "./breadcrumb-title";
import { GlobalSearchFields } from "./global-search";
import { Navigation } from "./navigation";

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

document.dispatchEvent(new CustomEvent("darkfinmo:navigation-mounted"));
