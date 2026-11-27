import { useState, type FormEvent, type ChangeEvent } from "react";
import {
  parseIssuerFilingFile,
  type IssuerFilingAuditStatus,
  type IssuerFilingRecord,
  type IssuerFilingRevisionStatus,
  type IssuerFilingStatementBasis,
} from "../issuer-filing-import.mjs";

import "./issuer-filing-importer.css";

type FilingInstrument = {
  symbol: string;
  name: string;
  exchangeId: "nse-equity" | "bse-equity";
  exchange: string;
  currency: string | null;
};

function downloadJson(fileName: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {
    type: "application/json;charset=utf-8",
  }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCsvTemplate() {
  const template = [
    "concept,value,unit,period_start,period_end,period_type,context_id,decimals,dimensions,label",
    "in-ci:RevenueFromOperations,0,iso4217:INR,2026-04-01,2026-09-30,duration,H1-2026,-3,,PLACEHOLDER - replace from source filing",
    "in-ci:ProfitLoss,0,iso4217:INR,2026-04-01,2026-09-30,duration,H1-2026,-3,,PLACEHOLDER - replace from source filing",
    "in-ci:Assets,0,iso4217:INR,,2026-09-30,instant,Q2-2026,-3,,PLACEHOLDER - replace from source filing",
  ].join("\n") + "\n";
  const url = URL.createObjectURL(new Blob([template], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "darkfinmo-issuer-facts-template.csv";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatAmount(value: number) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 4 }).format(value);
}

export function IssuerFilingImporter({ instrument }: { instrument: FilingInstrument }) {
  const [file, setFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const [filedAt, setFiledAt] = useState("");
  const [reportingPeriodEnd, setReportingPeriodEnd] = useState("");
  const [revisionStatus, setRevisionStatus] = useState<IssuerFilingRevisionStatus>("original");
  const [revisedAt, setRevisedAt] = useState("");
  const [auditStatus, setAuditStatus] = useState<IssuerFilingAuditStatus>("unknown");
  const [statementBasis, setStatementBasis] = useState<IssuerFilingStatementBasis>("unknown");
  const [currency, setCurrency] = useState(instrument.currency ?? "INR");
  const [confirmed, setConfirmed] = useState(false);
  const [record, setRecord] = useState<IssuerFilingRecord | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Choose the original exchange or issuer filing file. It will be read in this browser only.");
  const [busy, setBusy] = useState(false);

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0] ?? null;
    setFile(selected);
    setRecord(null);
    setConfirmed(false);
    setError("");
    setStatus(selected
      ? "Selected " + selected.name + ". Add source metadata, confirm the original filing, then validate locally."
      : "Choose an XBRL instance XML or normalized facts CSV file.");
  }

  async function validateFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setError("Choose an XBRL instance XML or normalized facts CSV file.");
      return;
    }
    setBusy(true);
    setError("");
    setRecord(null);
    setStatus("Reading and validating the filing locally in this browser…");
    try {
      if (file.size < 1 || file.size > 5 * 1024 * 1024) {
        throw new Error("The selected file must be between 1 byte and 5 MiB.");
      }
      const name = file.name.toLowerCase();
      const format = name.endsWith(".csv") ? "csv" : name.endsWith(".xml") || name.endsWith(".xbrl")
        ? "xml" : "";
      if (!format) throw new Error("Use an .xml, .xbrl or DarkFinMo normalized .csv file. ZIP and Inline XBRL HTML are not supported.");
      const text = await file.text();
      const parsed = await parseIssuerFilingFile(text, {
        format,
        fileName: file.name,
        fileBytes: file.size,
        instrument: {
          symbol: instrument.symbol,
          name: instrument.name,
          exchangeId: instrument.exchangeId,
          currency: instrument.currency,
        },
        currency,
        filing: {
          sourceUrl,
          filedAt,
          reportingPeriodEnd,
          revisionStatus,
          revisedAt,
          auditStatus,
          statementBasis,
        },
        reviewConfirmed: confirmed,
      });
      setRecord(parsed);
      setStatus(
        parsed.facts.length.toLocaleString("en-IN") +
        " numeric fact(s) parsed locally. Review the warnings and export only after checking the original document."
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The selected filing could not be imported.");
      setStatus("No filing bundle was accepted. The source file has not been uploaded or saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card ifi-shell" aria-labelledby="ifi-title">
      <div className="ifi-heading">
        <div>
          <div className="eyebrow">User-controlled primary-source import</div>
          <h3 id="ifi-title">Import issuer filing facts</h3>
          <p>{instrument.exchange} · {instrument.name} ({instrument.symbol}) · browser-local review</p>
        </div>
        <span className="badge amber">Not a verified feed</span>
      </div>
      <div className="ifi-disclosure" role="note">
        Select the XBRL instance file downloaded from the official filing page, or prepare a CSV using the DarkFinMo template. The importer does not fetch the document, call an API, upload it, save it to an account or use its values in forecasts. The source URL and all filing metadata are user-declared, not authenticated. Raw taxonomy tags remain unmapped until separately reviewed.
      </div>
      <form className="ifi-form" onSubmit={(event) => void validateFile(event)}>
        <label className="ifi-file">
          XBRL instance XML or normalized facts CSV
          <input type="file" accept=".xml,.xbrl,.csv,application/xml,text/xml,text/csv" onChange={onFileChange} disabled={busy} />
          <small>{file ? file.name + " · " + (file.size / 1024).toFixed(1) + " KiB" : "Maximum 5 MiB · original source file stays in this browser"}</small>
        </label>
        <label>
          Filing source URL (exchange or issuer document)
          <input type="url" required maxLength={2048} value={sourceUrl} onChange={(event) => { setSourceUrl(event.currentTarget.value); setRecord(null); setConfirmed(false); }} placeholder="https://www.nseindia.com/…" />\n          <small className="ifi-help">HTTPS reference only. DarkFinMo does not verify the page or prove that it hosts the selected file.</small>
        </label>
        <div className="ifi-grid">
          <label>Filing date<input type="date" required value={filedAt} onChange={(event) => { setFiledAt(event.currentTarget.value); setRecord(null); setConfirmed(false); }} /></label>
          <label>Reporting period end<input type="date" required value={reportingPeriodEnd} onChange={(event) => { setReportingPeriodEnd(event.currentTarget.value); setRecord(null); setConfirmed(false); }} /></label>
          <label>Declared currency<input type="text" required maxLength={3} pattern="[A-Za-z]{3}" value={currency} onChange={(event) => { setCurrency(event.currentTarget.value.toUpperCase()); setRecord(null); setConfirmed(false); }} /></label>
          <label>Original / revised<select value={revisionStatus} onChange={(event) => { setRevisionStatus(event.currentTarget.value as IssuerFilingRevisionStatus); setRecord(null); setConfirmed(false); }}><option value="original">Original filing</option><option value="revised">Revised filing</option></select></label>
          {revisionStatus === "revised" ? <label>Revision date<input type="date" required value={revisedAt} onChange={(event) => { setRevisedAt(event.currentTarget.value); setRecord(null); setConfirmed(false); }} /></label> : null}
          <label>Audit status<select value={auditStatus} onChange={(event) => { setAuditStatus(event.currentTarget.value as IssuerFilingAuditStatus); setRecord(null); setConfirmed(false); }}><option value="unknown">Not confirmed</option><option value="audited">Audited</option><option value="unaudited">Unaudited</option><option value="limited_review">Limited review</option></select></label>
          <label>Statement basis<select value={statementBasis} onChange={(event) => { setStatementBasis(event.currentTarget.value as IssuerFilingStatementBasis); setRecord(null); setConfirmed(false); }}><option value="unknown">Not confirmed</option><option value="standalone">Standalone</option><option value="consolidated">Consolidated</option></select></label>
        </div>
        <label className="ifi-confirm"><input type="checkbox" checked={confirmed} onChange={(event) => { setConfirmed(event.currentTarget.checked); setRecord(null); }} /> I checked that the issuer, exchange, reporting period, filing revision, audit status and standalone/consolidated basis match the original source.</label>
        <div className="ifi-actions">
          <button className="btn primary" type="submit" disabled={busy || !file || !confirmed}>{busy ? "Validating locally…" : "Validate filing locally"}</button>
          <button className="btn" type="button" onClick={downloadCsvTemplate}>Download CSV template</button>
          {record ? <button className="btn" type="button" onClick={() => downloadJson("darkfinmo-" + instrument.symbol.toLowerCase() + "-issuer-filing-facts.json", record)}>Export reviewed JSON</button> : null}
        </div>
        <p className="ifi-help">The CSV template contains zero-valued placeholder rows, not company figures. Replace every placeholder using the original filing before validating the file.</p>
      </form>
      <p className="ifi-status" role="status" aria-live="polite">{status}</p>
      {error ? <div className="mh-error" role="alert">{error}</div> : null}
      {record ? (
        <div className="ifi-results">
          <div className="ifi-summary">
            <div><span>Facts parsed</span><strong>{record.validation.factCount.toLocaleString("en-IN")}</strong></div>
            <div><span>Exchange / symbol</span><strong>{record.instrument.exchange} · {record.instrument.symbol}</strong></div>
            <div><span>Basis / audit</span><strong>{record.filing.statementBasis.replaceAll("_", " ")} · {record.filing.auditStatus.replaceAll("_", " ")}</strong></div>
            <div><span>Review status</span><strong>{record.validation.status.replaceAll("_", " ")}</strong></div>
          </div>
          {record.xbrl.entityIdentifiers.length ? <p className="tiny muted">XBRL entity identifier(s): {record.xbrl.entityIdentifiers.join(", ")} · compare with the issuer on the original filing.</p> : null}
          {record.validation.warnings.map((warning) => <p className="ifi-warning" key={warning}>{warning}</p>)}
          <div className="tablewrap">
            <table className="ifi-facts-table">
              <thead><tr><th>Taxonomy concept / CSV label</th><th className="right">Reported value</th><th>Unit</th><th>Period</th><th>Context</th></tr></thead>
              <tbody>{record.facts.slice(0, 15).map((fact, index) => (
                <tr key={fact.concept + "-" + (fact.contextId ?? "csv") + "-" + index}>
                  <td><strong>{fact.localName}</strong><small>{fact.label ?? fact.concept} · raw tag not mapped</small></td>
                  <td className="right">{formatAmount(fact.value)}</td>
                  <td>{fact.unit}</td>
                  <td>{fact.period.type === "instant" ? "As at " + fact.period.end : fact.period.start + " to " + fact.period.end}</td>
                  <td>{fact.contextId ?? "CSV supplied"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {record.facts.length > 15 ? <p className="tiny muted">Showing 15 of {record.facts.length.toLocaleString("en-IN")} facts. The JSON export retains all parsed facts.</p> : null}
          <p className="ifi-disclosure">Import remains local and descriptive. Numeric validation does not prove the filing is genuine, audited, correctly tagged or appropriate for a financial model. No recommendation, valuation, scenario or forecast was generated.</p>
        </div>
      ) : null}
      <div className="ifi-source-links">
        <a href="https://www.nseindia.in/companies-listing/corporate-integrated-filing" target="_blank" rel="noreferrer">NSE Integrated Filing–Financials</a>
        <a href="https://www.nseindia.com/companies-listing/corporate-filings-financial-results" target="_blank" rel="noreferrer">NSE Financial Results</a>
        <a href="https://www.bseindia.com/corporates/Comp_Resultsnew.aspx" target="_blank" rel="noreferrer">BSE Financial Results</a>
      </div>
    </section>
  );
}
