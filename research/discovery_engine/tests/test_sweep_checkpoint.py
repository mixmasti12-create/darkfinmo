from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "benchmark_private"))

import run_sweep
from run_sweep import (
    append_checkpoint,
    build_cases,
    case_key,
    completed_keys,
    read_checkpoint,
    write_summary,
)


def test_build_cases_expands_noise_slices_without_noising_stage_1b():
    cases = build_cases(
        ["1A", "1B", "1C"], [1, 17], [0.05, 0.15],
        budget_1a=40, budget_1b=23, budget_1c=40,
    )
    assert len(cases) == 10
    assert sum(row["task"] == "1A" for row in cases) == 4
    assert sum(row["task"] == "1B" for row in cases) == 2
    assert sum(row["task"] == "1C" for row in cases) == 4
    assert {row["noise"] for row in cases if row["task"] == "1B"} == {0.0}
    assert len({case_key(row) for row in cases}) == len(cases)


def test_checkpoint_records_completed_slices_and_retries_failed_slices(tmp_path):
    checkpoint = tmp_path / "checkpoint.jsonl"
    failed_case = {"task": "1A", "seed": 1, "noise": 0.05, "budget": 40}
    complete_case = {"task": "1B", "seed": 17, "noise": 0.0, "budget": 23}
    append_checkpoint(checkpoint, {"key": case_key(failed_case), "status": "failed", "attempt": 1})
    append_checkpoint(checkpoint, {"key": case_key(complete_case), "status": "complete", "attempt": 1})
    records = read_checkpoint(checkpoint)
    done = completed_keys(records)
    assert done == {case_key(complete_case)}
    retry = [case for case in (failed_case, complete_case) if case_key(case) not in done]
    assert retry == [failed_case]


def test_checkpoint_discards_only_a_torn_final_record(tmp_path):
    checkpoint = tmp_path / "checkpoint.jsonl"
    valid = {"key": "1B|seed=17|noise=0|budget=23", "status": "complete"}
    checkpoint.write_text(json.dumps(valid) + "\n" + '{"key":"partial"', encoding="utf-8")
    records = read_checkpoint(checkpoint)
    assert records == [valid]
    assert checkpoint.read_text(encoding="utf-8") == json.dumps(valid) + "\n"


def test_summary_is_rewritten_after_each_checkpoint(tmp_path):
    checkpoint = tmp_path / "checkpoint.jsonl"
    first = {"key": "1A|seed=1|noise=0.05|budget=40", "status": "complete"}
    second = {"key": "1B|seed=17|noise=0|budget=23", "status": "failed"}
    append_checkpoint(checkpoint, first)
    records = read_checkpoint(checkpoint)
    first_summary = write_summary(tmp_path, records, expected_runs=2)
    assert first_summary["completed_runs"] == 1
    assert first_summary["remaining_runs"] == 1
    append_checkpoint(checkpoint, second)
    second_summary = write_summary(tmp_path, read_checkpoint(checkpoint), expected_runs=2)
    saved = json.loads((tmp_path / "sweep_summary.json").read_text(encoding="utf-8"))
    assert second_summary["attempt_count"] == 2
    assert saved["completed_runs"] == 1
    assert saved["failed_attempt_count"] == 1


def test_main_runs_in_chunks_and_resumes_without_repeating_completed_slices(tmp_path, monkeypatch):
    calls = []

    def fake_run_one(case, output_dir, timeout_seconds=120):
        key = case_key(case)
        calls.append(key)
        return {"key": key, "status": "complete", "task": case["task"], "seed": case["seed"]}

    monkeypatch.setattr(run_sweep, "run_one", fake_run_one)
    common = [
        "run_sweep.py", "--tasks", "1B", "--seeds", "17", "42",
        "--noises", "0.05", "--chunk-size", "1", "--output-dir", str(tmp_path),
    ]
    monkeypatch.setattr(sys, "argv", common)
    run_sweep.main()
    first = json.loads((tmp_path / "sweep_summary.json").read_text(encoding="utf-8"))
    assert first["completed_runs"] == 1 and first["remaining_runs"] == 1
    assert len(calls) == 1

    monkeypatch.setattr(sys, "argv", common + ["--resume"])
    run_sweep.main()
    second = json.loads((tmp_path / "sweep_summary.json").read_text(encoding="utf-8"))
    assert second["completed_runs"] == 2 and second["remaining_runs"] == 0
    assert len(calls) == 2 and len(set(calls)) == 2

    run_sweep.main()
    assert len(calls) == 2
