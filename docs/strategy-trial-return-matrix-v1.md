# Comparable strategy trial-return matrix v1

**Status:** research-input validation only. This is not a DSR/PBO implementation and does not establish that a user supplied every attempted strategy.

## Purpose

The earlier final-holdout gate accepted a user-entered trial count and a completeness checkbox. That is too weak to support multiple-testing analysis. This slice replaces the numeric-only disclosure with an importable JSON return matrix and validates whether its strategy series are structurally comparable.

## Input contract

The UI requires one matrix for each currently evaluated horizon (1, 5 and 20 bars). All horizon matrices share the same dataset hash and the same trial IDs/configuration fingerprints, but each horizon has its own aligned return timestamps. Each matrix uses schema version 1 and contains:

- The canonical OHLCV dataset SHA-256 manifest hash.
- A forecast horizon in imported bars.
- Net percentage returns, not raw decimal returns.
- At least two distinct strategy/configuration records, with the same trial inventory present in all three horizon matrices.
- A unique trial ID and user-supplied configuration fingerprint for each record.
- At least 20 return observations per trial.
- Identical, strictly increasing UTC timestamps across every trial.

The Trading Intelligence UI validates all three horizon matrices before passing their common trial count into the multi-horizon research gate. At run time, the matrix dataset hash must match the canonical manifest generated from the currently imported OHLCV bars. If it does not match, the report is not run with that inventory.

## What validation means

The validator confirms structural alignment and uniqueness only. It does not independently recompute configuration fingerprints, verify the underlying market data, confirm transaction costs, authenticate returns, or discover strategies omitted from the user's file. The user still attests that all tried and discarded configurations are included. The count and completeness flag remain user-supplied assertions.

The matrix is not yet persisted as an immutable server-side ledger. The user can edit or replace the JSON before a research run. The output therefore reports user-supplied, unverified provenance.

## Statistical boundaries

The validator does not compute the Deflated Sharpe Ratio or Probability of Backtest Overfitting. A matrix that passes structural validation is only an input prerequisite. DSR and PBO require further documented assumptions and statistical implementations, including trial dependence/selection handling and a defensible definition of comparable return paths. Passing this validator does not turn a strategy into a production forecast or prove a profitable edge.

The existing final holdout, benchmark comparisons and minimum 20 settled observations per UP/DOWN/HOLD class remain unchanged. No live market provider, trading, broker connection, background worker or paid service is enabled.

## Acceptance checks

- Reject malformed JSON, unsupported schema versions and invalid dataset hashes.
- Reject duplicate trial IDs and duplicate configuration fingerprints.
- Reject non-UTC, unordered, duplicate or misaligned timestamps.
- Reject missing, non-finite or implausible return values.
- Require at least two trials and 20 common observations.
- Bind the matrix dataset hash to the exact imported dataset manifest at run time.
- Missing or invalid matrix prevents the trial inventory gate from passing.
- DSR/PBO remain explicitly not computed.
