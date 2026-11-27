import { useEffect } from "react";

export function GlobalSearchFields() {
  useEffect(() => {
    const form = document.querySelector<HTMLFormElement>("#globalSearch");
    if (!form) return;
    const onSubmit = (event: SubmitEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const input = form.querySelector<HTMLInputElement>("#symbolInput");
      const query = input?.value.trim() ?? "";
      if (query.length < 2) {
        input?.focus();
        return;
      }
      document.dispatchEvent(new CustomEvent("darkfinmo:navigate", { detail: "markets" }));
      document.dispatchEvent(new CustomEvent<string>("darkfinmo:market-search", { detail: query }));
    };
    form.addEventListener("submit", onSubmit, true);
    return () => form.removeEventListener("submit", onSubmit, true);
  }, []);

  return (
    <>
      <span aria-hidden="true">⌕</span>
      <input
        id="symbolInput"
        aria-label="Search stocks, companies and financial topics"
        placeholder="Search a stock, company or money topic"
        defaultValue=""
        autoComplete="off"
        autoCapitalize="none"
        maxLength={220}
      />
      <button className="btn primary" type="submit">Research</button>
    </>
  );
}
