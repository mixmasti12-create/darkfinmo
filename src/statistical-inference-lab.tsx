import { useEffect, useMemo, useState } from "react";
import type { AnalysisResult } from "./data-studio.types";
import { performTwoGroupInference, TWO_GROUP_DEFAULT_RESAMPLES } from "./statistical-inference";
import type { TwoGroupInferenceResult } from "./statistical-inference";
import "./statistical-inference-lab.css";

interface StatisticalInferenceLabProps {
  dataset: AnalysisResult;
}

function valuesForColumn(dataset: AnalysisResult, columnIndex: number) {
  return dataset.dataset.rows.map((row) => (row[columnIndex] ?? "").trim());
}

function categoryValues(dataset: AnalysisResult, columnIndex: number) {
  const seen = new Set<string>();
  for (const value of valuesForColumn(dataset, columnIndex)) {
    if (value) seen.add(value);
    if (seen.size > 12) return [];
  }
  return [...seen];
}

function firstGroupColumnIndex(dataset: AnalysisResult, excludedIndex: number) {
  return dataset.profile.columns.find((column) =>
    column.index !== excludedIndex &&
    column.type !== "empty" &&
    column.type !== "mixed" &&
    column.uniqueCount >= 2 &&
    column.uniqueCount <= 12,
  )?.index ?? -1;
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 5 }).format(value);
}

function formatPValue(value: number) {
  return value < 0.001 ? "< 0.001" : formatNumber(value);
}

export function StatisticalInferenceLab({ dataset }: StatisticalInferenceLabProps) {
  const numericColumns = useMemo(
    () => dataset.profile.columns.filter((column) => column.type === "number"),
    [dataset],
  );
  const [measureIndex, setMeasureIndex] = useState(() => numericColumns[0]?.index ?? -1);
  const groupColumns = useMemo(
    () => dataset.profile.columns.filter((column) =>
      column.index !== measureIndex &&
      column.type !== "empty" &&
      column.type !== "mixed" &&
      column.uniqueCount >= 2 &&
      column.uniqueCount <= 12,
    ),
    [dataset, measureIndex],
  );
  const [groupIndex, setGroupIndex] = useState(() => firstGroupColumnIndex(dataset, numericColumns[0]?.index ?? -1));
  const groupOptions = useMemo(
    () => groupIndex >= 0 ? categoryValues(dataset, groupIndex) : [],
    [dataset, groupIndex],
  );
  const [groupA, setGroupA] = useState(() => groupOptions[0] ?? "");
  const [groupB, setGroupB] = useState(() => groupOptions[1] ?? "");
  const [resamples, setResamples] = useState(String(TWO_GROUP_DEFAULT_RESAMPLES));
  const [result, setResult] = useState<TwoGroupInferenceResult | null>(null);
  const [excludedRows, setExcludedRows] = useState(0);
  const [error, setError] = useState("");
  const [runAt, setRunAt] = useState("");

  useEffect(() => {
    const nextMeasureIndex = dataset.profile.columns.find((column) => column.type === "number")?.index ?? -1;
    setMeasureIndex(nextMeasureIndex);
    setGroupIndex(firstGroupColumnIndex(dataset, nextMeasureIndex));
    setResult(null);
    setExcludedRows(0);
    setError("");
    setRunAt("");
  }, [dataset]);

  useEffect(() => {
    setGroupA(groupOptions[0] ?? "");
    setGroupB(groupOptions[1] ?? "");
    setResult(null);
    setError("");
  }, [groupIndex, groupOptions]);

  function runAnalysis() {
    setError("");
    setResult(null);
    setRunAt("");
    if (measureIndex < 0 || groupIndex < 0 || !groupA || !groupB || groupA === groupB) {
      setError("Choose one numeric measure and two different groups.");
      return;
    }
    const groupAValues: number[] = [];
    const groupBValues: number[] = [];
    let excluded = 0;

    for (const row of dataset.dataset.rows) {
      const groupValue = (row[groupIndex] ?? "").trim();
      if (groupValue !== groupA && groupValue !== groupB) continue;
      const rawValue = (row[measureIndex] ?? "").trim();
      const parsed = rawValue === "" ? Number.NaN : Number(rawValue);
      if (!Number.isFinite(parsed)) {
        excluded += 1;
      } else if (groupValue === groupA) {
        groupAValues.push(parsed);
      } else {
        groupBValues.push(parsed);
      }
    }

    try {
      const next = performTwoGroupInference(groupAValues, groupBValues, {
        resamples: Number(resamples),
      });
      setResult(next);
      setExcludedRows(excluded);
      setRunAt(new Date().toISOString());
    } catch (caught) {
      setExcludedRows(excluded);
      setError(caught instanceof Error ? caught.message : "The statistical analysis could not be completed.");
    }
  }

  return (
    <section className="card inference-lab" aria-labelledby="inference-lab-title">
      <div className="cardhead">
        <div>
          <h2 id="inference-lab-title">Two-group statistical inference</h2>
          <p className="tiny muted">Compare two independent groups using a reproducible randomization test and bootstrap interval.</p>
        </div>
        <span className="badge">Runs locally</span>
      </div>
      <div className="inference-disclosure" role="note">
        <strong>Method and scope:</strong> two-sided independent-samples permutation test plus a 95% percentile bootstrap interval for the mean difference (Group A − Group B). Assumes independent, exchangeable observations. Do not use for paired/repeated measurements, clustered samples or serial/time-dependent rows.
      </div>

      {numericColumns.length > 0 && groupColumns.length > 0 ? (
        <>
          <div className="inference-controls">
            <label>Numeric measure
              <select value={String(measureIndex)} onChange={(event) => {
                const nextIndex = Number(event.currentTarget.value);
                setMeasureIndex(nextIndex);
                if (nextIndex === groupIndex) setGroupIndex(firstGroupColumnIndex(dataset, nextIndex));
                setResult(null);
                setError("");
              }}>
                {numericColumns.map((column) => <option key={column.index} value={column.index}>{column.name}</option>)}
              </select>
            </label>
            <label>Group column
              <select value={String(groupIndex)} onChange={(event) => { setGroupIndex(Number(event.currentTarget.value)); setResult(null); setError(""); }}>
                {groupColumns.map((column) => <option key={column.index} value={column.index}>{column.name}</option>)}
              </select>
            </label>
            <label>Group A
              <select value={groupA} onChange={(event) => { setGroupA(event.currentTarget.value); setResult(null); setError(""); }}>
                {groupOptions.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label>Group B
              <select value={groupB} onChange={(event) => { setGroupB(event.currentTarget.value); setResult(null); setError(""); }}>
                {groupOptions.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label>Resamples
              <select value={resamples} onChange={(event) => { setResamples(event.currentTarget.value); setResult(null); setError(""); }}>
                <option value="999">999 · faster</option>
                <option value="1999">1,999 · balanced</option>
                <option value="4999">4,999 · slower</option>
              </select>
            </label>
          </div>
          <div className="inference-actions">
            <button className="btn primary" type="button" onClick={runAnalysis} disabled={!groupA || !groupB || groupA === groupB}>
              Run independent-groups analysis
            </button>
            <span className="tiny muted">Up to 2,500 combined rows · no upload or external API request.</span>
          </div>
          {error ? <p className="inference-error" role="alert">{error}</p> : null}
          {result ? (
            <div className="inference-results" aria-labelledby="inference-results-title">
              <div className="inference-results-head">
                <h3 id="inference-results-title">Permutation and bootstrap results</h3>
                <span className="tiny muted">Calculated {new Date(runAt).toLocaleString()}</span>
              </div>
              <div className="inference-metrics">
                <div><span>{groupA} · n = {result.groupACount}</span><strong>{formatNumber(result.groupAMean)}</strong><small>Mean of {measureIndex >= 0 ? dataset.dataset.headers[measureIndex] : "measure"}</small></div>
                <div><span>{groupB} · n = {result.groupBCount}</span><strong>{formatNumber(result.groupBMean)}</strong><small>Mean of {measureIndex >= 0 ? dataset.dataset.headers[measureIndex] : "measure"}</small></div>
                <div><span>Observed mean difference</span><strong>{formatNumber(result.observedDifference)}</strong><small>Group A minus Group B</small></div>
                <div><span>Two-sided permutation p-value</span><strong>{formatPValue(result.pValue)}</strong><small>Monte Carlo estimate; plus-one correction</small></div>
              </div>
              <div className="inference-interval">
                <strong>95% bootstrap percentile interval for the mean difference</strong>
                <span>{formatNumber(result.intervalLower)} to {formatNumber(result.intervalUpper)}</span>
              </div>
              <p className="tiny muted">Resamples: {result.resamples.toLocaleString("en-IN")} · Seed: {result.seed} · Invalid/missing measure values excluded: {excludedRows}</p>
              <div className="inference-disclosure" role="note">
                <strong>Interpret carefully:</strong> the p-value is not the probability that the null hypothesis is true and does not measure practical importance or causality. The permutation test addresses a same-distribution null under exchangeability; it is not a general test of equal means when group distributions differ. The percentile interval is a simple bootstrap method and may be unreliable with very small or highly skewed samples. Adjust for multiple comparisons when testing many pairs or measures.
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <p className="inference-empty">This dataset needs at least one numeric column and one separate grouping column with between 2 and 12 observed values. Import a suitable dataset in Data Studio to use this analysis.</p>
      )}
    </section>
  );
}
