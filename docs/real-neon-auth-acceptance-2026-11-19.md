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
