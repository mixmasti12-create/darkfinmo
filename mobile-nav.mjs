const sidebar = document.querySelector("#sidebar");
const menuButton = document.querySelector("#menuBtn");
const workspace = document.querySelector(".workspace");

if (sidebar instanceof HTMLElement && menuButton instanceof HTMLButtonElement) {
  const mobileQuery = window.matchMedia("(max-width: 820px)");
  let drawerOpen = false;

  const style = document.createElement("style");
  style.textContent = `
    .mobile-nav-backdrop { position: fixed; inset: 0; z-index: 45; border: 0; padding: 0; cursor: pointer; background: rgba(3, 9, 14, 0.66); backdrop-filter: blur(1px); }
    .mobile-nav-backdrop[hidden] { display: none !important; }
    .mobile-nav-close { display: none; align-items: center; justify-content: center; align-self: flex-end; margin: -10px 0 -8px; padding: 8px 11px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel2); color: var(--text); font: inherit; font-size: 12px; font-weight: 700; }
    @media (max-width: 820px) { .mobile-nav-close { display: inline-flex; } .side { overflow-y: auto; overscroll-behavior: contain; } }
    @media (min-width: 821px) { .mobile-nav-backdrop { display: none !important; } .mobile-nav-close { display: none !important; } }
    @media (prefers-reduced-motion: reduce) { #sidebar { transition: none !important; } }
    body.mobile-nav-open { overflow: hidden; }
  `;
  document.head.append(style);

  const backdrop = document.createElement("div");
  backdrop.className = "mobile-nav-backdrop";
  backdrop.hidden = true;
  backdrop.setAttribute("aria-hidden", "true");
  document.body.append(backdrop);

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "mobile-nav-close";
  closeButton.textContent = "Close navigation ✕";
  closeButton.setAttribute("aria-label", "Close navigation");
  closeButton.dataset.mobileNavClose = "true";
  sidebar.querySelector(".brand")?.after(closeButton);

  menuButton.setAttribute("aria-controls", "sidebar");
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.setAttribute("aria-label", "Open navigation");

  function isMobile() { return mobileQuery.matches; }

  function setDrawerOpen(open, restoreFocus = true) {
    drawerOpen = Boolean(open && isMobile());
    sidebar.classList.toggle("open", drawerOpen);
    backdrop.hidden = !drawerOpen;
    sidebar.inert = isMobile() && !drawerOpen;
    sidebar.setAttribute("aria-hidden", String(isMobile() && !drawerOpen));
    if (workspace instanceof HTMLElement) workspace.inert = drawerOpen;
    document.body.classList.toggle("mobile-nav-open", drawerOpen);
    menuButton.setAttribute("aria-expanded", String(drawerOpen));
    menuButton.setAttribute("aria-label", drawerOpen ? "Close navigation" : "Open navigation");
    if (drawerOpen) closeButton.focus();
    else if (restoreFocus) menuButton.focus();
  }

  menuButton.addEventListener("click", (event) => {
    if (!isMobile()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setDrawerOpen(!drawerOpen);
  }, true);

  closeButton.addEventListener("click", () => setDrawerOpen(false));
  backdrop.addEventListener("click", () => setDrawerOpen(false));

  sidebar.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(".nav button[data-page]") && isMobile() && drawerOpen) setDrawerOpen(false);
  });

  document.addEventListener("keydown", (event) => {
    if (!drawerOpen || !isMobile()) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setDrawerOpen(false);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...sidebar.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element instanceof HTMLElement && element.getAttribute("aria-hidden") !== "true" && element.getClientRects().length > 0);
    if (focusable.length === 0) {
      event.preventDefault();
      closeButton.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !sidebar.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !sidebar.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  });

  window.addEventListener("resize", () => {
    if (!isMobile() && drawerOpen) setDrawerOpen(false, false);
  });
  mobileQuery.addEventListener?.("change", (event) => {
    if (!event.matches && drawerOpen) setDrawerOpen(false, false);
    else if (event.matches && !drawerOpen) setDrawerOpen(false, false);
  });
  setDrawerOpen(false, false);
}
