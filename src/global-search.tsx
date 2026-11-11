export function GlobalSearchFields() {
  return (
    <>
      <span aria-hidden="true">⌕</span>
      <input
        id="symbolInput"
        aria-label="Search a ticker or company"
        placeholder="Search ticker or company…"
        defaultValue="NIFTY 50"
      />
      <button className="btn primary" type="submit">Analyze ↗</button>
    </>
  );
}
