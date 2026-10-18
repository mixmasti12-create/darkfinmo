import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Navigation } from "./navigation";

const host = document.querySelector<HTMLElement>("#sidebar");
if (!host) throw new Error("DarkFinmo navigation mount point #sidebar is missing.");

const root = createRoot(host);
flushSync(() => root.render(<Navigation />));
document.dispatchEvent(new CustomEvent("darkfinmo:navigation-mounted"));
