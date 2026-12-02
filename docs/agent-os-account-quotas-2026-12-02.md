# DarkFinMo Agent OS account queue quotas — 2 December 2026

## Status

Merged migration: `db/migrations/0011_agent_os_account_quotas.sql`  
GitHub PR: [#130](https://github.com/mixmasti12-create/darkfinmo/pull/130), merged as `493e16bdc0b3e238d0309b540959746e51feff38`  
Validation branch: `agent-os-account-quota-validation-2026-12-02` (`br-autumn-silence-bi9cfjdj`)  
Parent: production Neon `main` (`br-withered-dust-big1cizz`)

The migration follows `0010_agent_os_persistent_execution.sql`. Migrations 0010 and 0011 were applied to the disposable Neon child branch for acceptance. Both files are now merged into GitHub `main`; neither migration has been applied to production Neon.

## Admission limits

- 12 new queue rows per signed-in account per UTC calendar day.
- 3 non-terminal queue tasks per account at a time.
- Non-terminal states: `queued`, `leased`, `running`, `cancel_requested`, and `failed_retryable`.
- Terminal states: `succeeded`, `failed_terminal`, `cancelled`, and `expired`.

The values are deliberately conservative queue limits for a free-first pilot, not a promise about LLM, model-hosting or external API cost. Those later adapters need separate provider-specific token/request budgets and circuit breakers.

## Data model and enforcement

The migration adds two private ledger tables:

- `agent_os_job_quota_daily_usage`: one row per account and UTC date, with an atomic `jobs_created` counter.
- `agent_os_job_quota_account_state`: one row per account, with an atomic `active_jobs` counter across all creation dates.

Both tables have RLS enabled. `PUBLIC`, `anonymous`, `authenticated`, and `agent_os_worker` receive no direct table privileges. Only `agent_os_execution_owner` can select, insert and update these ledgers.

An `AFTER INSERT` trigger charges quota only after PostgreSQL has accepted the queue row through the existing authenticated owner RLS check. This is deliberate: idempotent `ON CONFLICT DO NOTHING` retries do not fire the insert trigger and do not consume quota a second time. The trigger uses conditional row updates, not a read-then-write count, so concurrent requests cannot overshoot the cap.

A second `AFTER UPDATE OF status` trigger decrements `active_jobs` only on a non-terminal-to-terminal transition. It never decrements `jobs_created`; cancellation, success, expiry and terminal failure release active capacity but do not refund the daily request allowance.

Existing queue rows are backfilled before the triggers are installed. The migration takes a `SHARE ROW EXCLUSIVE` lock on the queue during backfill and trigger installation so concurrent queue inserts/status transitions cannot race the initial counters.

The quota trigger functions are `SECURITY DEFINER`, owned by the restricted `agent_os_execution_owner` role, use a pinned `search_path`, and are not executable by authenticated, anonymous or worker API roles. The worker itself does not gain direct quota-table access.

## Isolated acceptance evidence

The disposable Neon child branch was created from production `main`, and migrations 0010 and 0011 were applied in order.

- Pre-existing queue data was backfilled: two queued jobs became daily usage 2 / active tasks 2.
- A duplicate idempotency insert using `ON CONFLICT DO NOTHING` left the counter unchanged.
- The third active job was admitted; the fourth was rejected with SQLSTATE `54000`.
- Cancelling an active job decremented the active counter; another job could then be admitted.
- Eight insert-and-cancel cycles filled daily usage from 4 to 12 and returned active usage to 0.
- A new thirteenth task was rejected while a duplicate retry for an existing key still returned without consuming quota.
- Two concurrent insert transactions started with one daily slot left resulted in one accepted row and one rejection; daily usage ended at 12.
- Two concurrent insert transactions started with two active slots occupied resulted in one accepted row and one rejection; active usage ended at 3.
- A second and third synthetic account had independent counters; a cap reached by one account did not block another.

The acceptance branch contains synthetic test accounts and queue rows only.

## Production boundary

- GitHub `main` contains migrations 0010 and 0011, including the consent-bound execution contract and the per-account quota migration.
- Production Neon remains on migration 0009; migrations 0010 and 0011 have not been applied there.
- Read-only production catalogue inspection on 2 December confirmed that the worker slots, consent events, quota ledgers, claim/consent RPCs and worker roles are absent.
- No production trigger, quota ledger, worker login, Function, schedule, secret or environment variable was changed.
- The worker remains undeployed and disabled; the cloud queue remains manual-only.
- The quota disclosure is merged in source and present in the GitLab mirror, but is not in the currently live Render deployment.

This migration enforces queue admission only. It does not create a worker, authorize background execution, select a model provider, or enforce LLM/API usage budgets.
