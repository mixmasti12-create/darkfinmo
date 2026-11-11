import { useEffect, useState, type FormEvent } from "react";
import {
  addAccountWatchlistItem,
  listAccountWatchlist,
  removeAccountWatchlistItem,
  type AccountWatchlistRecord
} from "./workspace-store";
import "./account-watchlist.css";

export function AccountWatchlist() {
  const [items, setItems] = useState<AccountWatchlistRecord[]>([]);
  const [symbol, setSymbol] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const clearAccountData = () => {
      setItems([]);
      setLoaded(false);
      setBusy(false);
      setMessage("Signed out. Sign in again to load your account watchlist.");
    };
    document.addEventListener("darkfinmo:account-signed-out", clearAccountData);
    return () => document.removeEventListener("darkfinmo:account-signed-out", clearAccountData);
  }, []);

  async function loadItems() {
    if (busy) return;
    setBusy(true);
    setMessage("Loading your private account watchlist…");
    try {
      const records = await listAccountWatchlist(50);
      setItems(records);
      setLoaded(true);
      setMessage(records.length
        ? "Loaded " + records.length + " account watchlist item(s)."
        : "Your account watchlist is empty.");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "The account watchlist could not be loaded.");
    } finally {
      setBusy(false);
    }
  }

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const candidate = symbol.trim().toUpperCase();
    if (items.some((item) => item.symbol === candidate)) {
      setMessage(candidate + " is already in your account watchlist.");
      return;
    }
    setBusy(true);
    setMessage("Adding " + candidate + " to your private account watchlist…");
    try {
      const record = await addAccountWatchlistItem(candidate);
      if (loaded) setItems((current) => [record, ...current.filter((item) => item.symbol !== record.symbol)].slice(0, 50));
      setSymbol("");
      setMessage(candidate + " added to your account watchlist." + (loaded ? "" : " Load the account list to display all saved symbols."));
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "The item could not be added.");
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(record: AccountWatchlistRecord) {
    if (busy) return;
    setBusy(true);
    setMessage("Removing " + record.symbol + "…");
    try {
      await removeAccountWatchlistItem(record.id);
      setItems((current) => current.filter((item) => item.id !== record.id));
      setMessage(record.symbol + " removed from your account watchlist.");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "The item could not be removed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card account-watchlist" aria-labelledby="account-watchlist-title">
      <div className="cardhead">
        <div>
          <h2 id="account-watchlist-title">Private account watchlist</h2>
          <p className="tiny muted">Keep symbols attached to your signed-in account and access them on another device.</p>
        </div>
        <button className="btn small" type="button" onClick={() => void loadItems()} disabled={busy}>
          {busy ? "Working…" : loaded ? "Refresh account list" : "Load account list"}
        </button>
      </div>
      <form className="account-watchlist-form" onSubmit={(event) => void addItem(event)}>
        <label className="field">
          <span>Ticker or instrument</span>
          <input
            value={symbol}
            onChange={(event) => setSymbol(event.currentTarget.value)}
            maxLength={32}
            placeholder="e.g. RELIANCE, NIFTY 50, BTC-USD"
            autoComplete="off"
            required
          />
        </label>
        <button className="btn primary" type="submit" disabled={busy || !symbol.trim()}>Add to account</button>
      </form>
      <p className="tiny muted">This list stores symbols only. It does not fetch prices, create trades, or replace the separate browser-local watchlist.</p>
      {message ? <p className="account-watchlist-status" role="status" aria-live="polite">{message}</p> : null}
      {loaded ? (
        items.length ? (
          <ul className="account-watchlist-list">
            {items.map((item) => (
              <li key={item.id}>
                <div><strong>{item.symbol}</strong><span className="tiny muted">Added {new Date(item.added_at).toLocaleString()}</span></div>
                <button className="btn ghost small" type="button" onClick={() => void removeItem(item)} disabled={busy} aria-label={"Remove " + item.symbol}>Remove</button>
              </li>
            ))}
          </ul>
        ) : <p className="tiny muted">No symbols saved to this account yet.</p>
      ) : <p className="tiny muted">Load the account list after signing in to see saved symbols.</p>}
    </section>
  );
}
