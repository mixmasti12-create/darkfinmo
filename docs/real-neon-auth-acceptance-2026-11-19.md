# Real Neon Auth and RLS acceptance — 2026-11-19

## Result

<badge>PASS — isolated validation branch only</badge>

The one-off GitHub Actions workflow **Real Neon account and RLS browser validation** passed on GitHub main commit `09416ed86fbf4fb350bedc3d1cad84fd7132a2d5` (run [44521941047](https://github.com/mixmasti12-create/darkfinmo/actions/runs/44521941047)).

Before signup, the workflow checked the public preview health endpoint and its built JavaScript bundle. Both the Auth endpoint and Data API endpoint mapped to the isolated Neon validation branch; neither mapped to the default `main` branch. The app remained in demo mode and trading stayed disabled.

## Browser acceptance performed against real Neon services

- Created two temporary synthetic accounts using `example.test` addresses.
- Confirmed Neon email/password sign-up and sign-in succeeded without email verification.
- Confirmed each account's private profile was inserted and loaded.
- Reloaded the browser and confirmed the session and profile were restored.
- Added `NIFTY 50` to Account A's private watchlist.
- Signed out and created Account B; its private watchlist was empty.
- Added `SENSEX` to Account B, signed out, and signed back in as Account A.
- Confirmed Account A saw `NIFTY 50` but not Account B's `SENSEX`.
- Signed out at the end of the run.

This exercised the actual Neon Auth service, authenticated Data API requests, profile and watchlist persistence, and the validation branch's row-level policies. It was not a mock.

## Test account cleanup

The workflow emitted two exact synthetic Auth user IDs. Both were deleted from the isolated validation branch after the run using the Neon Auth user deletion operation. A read-only aggregate count immediately before and after cleanup was identical:

| Aggregate | Before | After |
|---|---:|---:|
| Neon Auth users | 10 | 10 |
| User profiles | 6 | 6 |
| Account watchlist items | 1 | 1 |
| Workspace records | 0 | 0 |

No account identities, passwords, or existing user records were inspected. The synthetic email addresses and passwords were not printed in the workflow logs.

## Release and CI evidence

- GitHub main: `09416ed86fbf4fb350bedc3d1cad84fd7132a2d5`
- Render preview deployment: `dep-dbvecpbm8hqs739oh66g`
- Render source mirror commit: `acf79a6dbbdc15c3182e5161e7338db93ed581fd`
- Render build: 220 tests passed, 0 failed; production build and built-server smoke passed.
- GitHub regular CI: passed (run `44521941093`).
- Data Studio/ML/Scientist browser and accessibility suite: passed (run `44521941034`).
- Live Render-to-Neon branch audit: passed (run `44521941142`).
- Real Neon Auth/RLS browser acceptance: passed (run `44521941047`).

## Boundaries and remaining gates

1. This acceptance is for the isolated Neon validation branch and the DarkFinMo preview deployment only.
2. The Neon default `main` branch was not migrated, modified, or used for test writes. It still lacks `workspace_records` and retains the old identity defaults noted in the Phase 2 audit.
3. The legacy Render service named `darkfinmo-react-validation` maps to Neon `main`; despite its name, it is **not** the safe test target.
4. Production account persistence is not approved. Applying migrations to the default branch still requires explicit user approval.
5. Account recovery, email verification, session expiry, and backup/restore behavior remain separate acceptance gates.

No trades were placed. No live user records were modified.


## Follow-up: real Neon workspace persistence acceptance — 2026-11-19

The expanded workflow **Real Neon account, workspace persistence and RLS browser validation** passed on GitHub main commit `96c1a74f6634214aa977e573feb4f250167104df` (run [44524194415](https://github.com/mixmasti12-create/darkfinmo/actions/runs/44524194415)).

The test again preflighted the public Render preview health endpoint and built bundles. The preview remained in demo mode and the Auth and Data API hosts matched the isolated validation branch, not the default Neon `main` branch.

### Workspace acceptance performed against real Neon services

- Account A uploaded a generated 60-row CSV to Data Studio, explicitly saved its parsed dataset, and reopened it from the account workspace.
- ML Workbench ran a local regression against that dataset and saved its experiment summary to `workspace_records`.
- The returned experiment payload contained aggregate result metrics and did not contain `predictions` or `intervalPredictions` arrays.
- The browser was reloaded; Account A restored its session and could load the saved dataset and experiment history again.
- Account B signed up on the same isolated branch. Its authenticated dataset and experiment list queries both returned empty arrays; it could not read Account A's saved records.
- After signing back in as Account A, both the dataset and experiment summary were still readable. Account A could see its own `NIFTY 50` watchlist item and not Account B's `SENSEX` item.
- The test signed out at the end.

This exercised actual Neon Auth and Neon Data API calls with the real `workspace_records` table and owner-only RLS policies. It was not a mocked API test.

### Cleanup and aggregate verification

Both generated synthetic accounts were deleted from the isolated validation branch after the run. The read-only aggregate table counts returned exactly to the pre-run baseline:

| Aggregate | Before | After |
|---|---:|---:|
| Neon Auth users | 10 | 10 |
| User profiles | 6 | 6 |
| Account watchlist items | 1 | 1 |
| Workspace records | 0 | 0 |

No existing account identities or user rows were inspected. The test used `example.test` addresses and random passwords; neither was printed. The workspace rows were removed through the account foreign-key cascade.

### Follow-up CI and deployment evidence

- Merged PR: [#31](https://github.com/mixmasti12-create/darkfinmo/pull/31), merge commit `96c1a74f6634214aa977e573feb4f250167104df`.
- Main CI: passed ([run 44524194524](https://github.com/mixmasti12-create/darkfinmo/actions/runs/44524194524)).
- Data Studio, ML Workbench and Scientist Lab browser smoke: passed ([run 44524194485](https://github.com/mixmasti12-create/darkfinmo/actions/runs/44524194485)).
- Live Render-to-Neon branch mapping audit: passed ([run 44524194584](https://github.com/mixmasti12-create/darkfinmo/actions/runs/44524194584)).
- Real Neon Auth, workspace persistence and two-user RLS acceptance: passed ([run 44524194415](https://github.com/mixmasti12-create/darkfinmo/actions/runs/44524194415)).

The Render preview runtime was not redeployed for this change: PR #31 changed only the QA browser script and workflow labels. The current preview deployment remains the previously verified runtime build.

## Remaining limits

- This is acceptance for the isolated validation branch and preview only. The default Neon `main` branch remains unmigrated and untouched.
- Production account persistence is not approved. Applying migrations to the default branch still requires explicit user approval.
- This run did not test Research Desk evidence writes, payload-size boundary rejection, password recovery, email verification, session expiry, or backup/restore.
- Neon Auth is configured with a shared mail provider. Recovery/email tests should wait for a controlled test mailbox and explicit verification of mail routing.
- No trades were placed and no live user records were modified.
