import { useEffect } from "react";

export function GlobalSearchFields() {
  useEffect(() => {
    const form = document.querySelector<HTMLFormElement>("#globalSearch");
    if (!form) return;
    const onSubmit = (event: SubmitEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const input = form.querySelector<HTMLInputElement>("#symbolInput");
      const symbol = input?.value.trim().toUpperCase() ?? "";
      document.dispatchEvent(new CustomEvent("darkfinmo:navigate", { detail: "markets" }));
      document.dispatchEvent(new CustomEvent<string>("darkfinmo:market-search", { detail: symbol }));
    };
    form.addEventListener("submit", onSubmit, true);
    return () => form.removeEventListener("submit", onSubmit, true);
  }, []);

  return (
    <>
      <span aria-hidden="true">⌕</span>
      <input
        id="symbolInput"
        aria-label="Search a US ticker"
        placeholder="US ticker, e.g. AAPL"
        defaultValue="AAPL"
        autoComplete="off"
        autoCapitalize="characters"
        maxLength={16}
      />
      <button className="btn primary" type="submit">Research</button>
    </>
  );
}
