import { useEffect, useMemo, useState } from "react";
import type { AnalysisResult } from "./data-studio.types";
import {
  performPairedInference,
  PAIRED_INFERENCE_DEFAULT_RESAMPLES,
} from "./paired-statistical-inference";
import type { PairedInferenceResult } from "./paired-statistical-inference";
import "./paired-statistical-inference-lab.css";

interface PairedStatisticalInferenceLabProps {
  dataset: AnalysisResult;
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 5 }).format(value);
}

function formatPValue(value: number) {
  return value < 0.001 ? "< 0.001" : formatNumber(value);
}

export function PairedStatisticalInferenceLab({ dataset }: PairedStatisticalInferenceLabProps) {
  const numericColumns = useMemo(
    () => dataset.profile.columns.filter((column) => column.type === "number"),
    [dataset],
  );
  const [beforeIndex, setBeforeIndex] = useState(() => numericColumns[0]?.index ?? -1);
  const [afterIndex, setAfterIndex] = useState(() => numericColumns[1]?.index ?? -1);
  const [resamples, setResamples] = useState(String(PAIRED_INFERENCE_DEFAULT_RESAMPLES));
  const [result, setResult] = useState<PairedInferenceResult | null>(null);
  const [excludedRows, setExcludedRows] = useState(0);
  const [error, setError] = useState("");
  const [runAt, setRunAt] = useState("");

  useEffect(() => {
    setBeforeIndex(numericColumns[0]?.index ?? -1);
    setAfterIndex(numericColumns[1]?.index ?? -1);
    setResult(null);
    setExcludedRows(0);
    setError("");
    setRunAt("");
  }, [dataset]);

  function runAnalysis() {
    setError("");
    setResult(null);
    setRunAt("");
    if (beforeIndex < 0 || afterIndex < 0 || beforeIndex === afterIndex) {
      setError("Choose two different numeric columns whose values are paired within each row.");
      return;
    }

    const before: number[] = [];
    const after: number[] = [];
    let excluded = 0;
    for (const row of dataset.dataset.rows) {
      const beforeRaw = (row[beforeIndex] ?? "").trim();
      const afterRaw = (row[afterIndex] ?? "").trim();
      const beforeValue = beforeRaw === "" ? Number.NaN : Number(beforeRaw);
      const afterValue = afterRaw === "" ? Number.NaN : Number(afterRaw);
      if (!Number.isFinite(beforeValue) || !Number.isFinite(afterValue)) {
        excluded += 1;
        continue;
      }
      before.push(beforeValue);
      after.push(afterValue);
    }

    try {
      const next = performPairedInference(before, after, { resamples: Number(resamples) });
      setResult(next);
      setExcludedRows(excluded);
      setRunAt(new Date().toISOString());
    } catch (caught) {
      setExcludedRows(excluded);
      setError(caught instanceof Error ? caught.message : "The paired statistical analysis could not be completed.");
    }
  }

  return (
    <section className="card paired-inference-lab" aria-labelledby="paired-inference-lab-title">
      <div className="cardhead">
        <div>
          <h2 id="paired-inference-lab-title">Paired before/after analysis</h2>
          <p className="tiny muted">Compare two measurements recorded for the same unit on each row.</p>
        </div>
        <span className="badge">Runs locally</span>
      </div>
      <div className="paired-inference-disclosure" role="note">
        <strong>Pairing requirement:</strong> each row must represent the same subject, unit or matched observation in both selected columns. Do not use this for unrelated groups or rows that have been independently sorted. The sign-flip test assumes before/after labels are exchangeable within each pair under the null. It does not establish causality.
      </div>

      {numericColumns.length >= 2 ? (
        <>
          <div className="paired-inference-controls">
            <label>Before measurement
              <select value={String(beforeIndex)} onChange={(event) => {
                const nextIndex = Number(event.currentTarget.value);
                setBeforeIndex(nextIndex);
                if (nextIndex === afterIndex) {
                  setAfterIndex(numericColumns.find((column) => column.index !== nextIndex)?.index ?? -1);
                }
                setResult(null);
                setError("");
              }}>
                {numericColumns.map((column) => <option key={column.index} value={column.index}>{column.name}</option>)}
              </select>
            </label>
            <label>After measurement
              <select value={String(afterIndex)} onChange={(event) => {
                setAfterIndex(Number(event.currentTarget.value));
                setResult(null);
                setError("");
              }}>
                {numericColumns.map((column) => <option key={column.index} value={column.index}>{column.name}</option>)}
              </select>
            </label>
            <label>Bootstrap resamples
              <select value={resamples} onChange={(event) => {
                setResamples(event.currentTarget.value);
                setResult(null);
                setError("");
              }}>
                <option value="999">999 · faster</option>
                <option value="1999">1,999 · balanced</option>
                <option value="4999">4,999 · slower</option>
              </select>
            </label>
          </div>
          <div className="paired-inference-actions">
            <button className="btn primary" type="button" onClick={runAnalysis} disabled={beforeIndex < 0 || afterIndex < 0 || beforeIndex === afterIndex}>
              Run paired measurements analysis
            </button>
            <span className="tiny muted">Up to 2,500 complete pairs · no upload or external API request.</span>
          </div>
          {error ? <p className="paired-inference-error" role="alert">{error}</p> : null}
          {result ? (
            <div className="paired-inference-results" aria-labelledby="paired-inference-results-title">
              <div className="paired-inference-results-head">
                <h3 id="paired-inference-results-title">Paired-measurement results</h3>
                <span className="tiny muted">Calculated {new Date(runAt).toLocaleString()}</span>
              </div>
              <div className="paired-inference-metrics">
                <div><span>Matched pairs</span><strong>{result.pairCount.toLocaleString("en-IN")}</strong><small>Valid before/after rows</small></div>
                <div><span>Mean before</span><strong>{formatNumber(result.meanBefore)}</strong><small>{dataset.dataset.headers[beforeIndex]}</small></div>
                <div><span>Mean after</span><strong>{formatNumber(result.meanAfter)}</strong><small>{dataset.dataset.headers[afterIndex]}</small></div>
                <div><span>Mean change</span><strong>{formatNumber(result.meanChange)}</strong><small>After minus before</small></div>
                <div><span>Median change</span><strong>{formatNumber(result.medianChange)}</strong><small>After minus before</small></div>
                <div><span>Standardized mean change (dᶻ)</span><strong>{result.standardizedMeanChange === null ? "Not defined" : formatNumber(result.standardizedMeanChange)}</strong><small>Mean change / SD of paired changes</small></div>
                <div><span>Sign-flip permutation p-value</span><strong>{formatPValue(result.pValue)}</strong><small>{result.permutationMode === "exact" ? "Exact enumeration" : "Seeded Monte Carlo estimate"}</small></div>
              </div>
              <div className="paired-inference-interval">
                <strong>95% paired bootstrap percentile interval for the mean change</strong>
                <span>{formatNumber(result.intervalLower)} to {formatNumber(result.intervalUpper)}</span>
              </div>
              <p className="tiny muted">Permutation mode: {result.permutationMode} · Sign-flip permutations: {result.resamples.toLocaleString("en-IN")} · Bootstrap resamples: {Number(resamples).toLocaleString("en-IN")} · Seed: {result.seed} · Incomplete/invalid rows excluded: {excludedRows}</p>
              <div className="paired-inference-disclosure" role="note">
                <strong>Interpret carefully:</strong> the p-value is not the probability that the null hypothesis is true. The exact sign-flip test is used only up to 16 pairs; larger samples use a Monte Carlo approximation with a plus-one correction. The percentile interval is a simple bootstrap method and can be unreliable with very small or highly skewed differences. Pre/post differences can still be confounded by time, selection or other changes. Consider a pre-specified design and a suitable control group before making causal claims.
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <p className="paired-inference-empty">This dataset needs at least two numeric columns to compare paired before/after measurements. Import a suitable dataset in Data Studio to use this analysis.</p>
      )}
    </section>
  );
}
