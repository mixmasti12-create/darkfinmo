# Authenticated workspace browser validation

The browser suite in `.qa/account-workspace-browser.mjs` exercises DarkFinMo's existing account UI and private watchlist against a disposable in-memory mock service. The test-only build points Auth and Data API at same-origin paths (`/mock-auth` and `/mock-rest/v1`); Playwright intercepts them before the local server receives them. All other external requests are blocked.

## Covered by the mock browser suite

- Email sign-up and private profile creation.
- A rejected password followed by successful sign-in.
- Session restoration after a full page reload.
- Sign-out and client-side account-data clearing.
- Private account watchlist load, add, refresh and remove.
- Two mock users with distinct bearer tokens and isolated profile/watchlist stores.
- Rejection of private Data API requests that do not carry the active mock user's token.

The mock returns user-scoped rows only after validating the request's mock bearer token. The test never uses production credentials, a real email address, a real Neon Auth URL, a Neon database, or the Render deployment. The synthetic `example.test` email identities and passwords exist only in the in-memory test process.

## What this does not prove

This is a browser-level client integration test, **not** a real Neon Auth or Neon Row-Level Security acceptance test. It cannot prove the live Auth endpoint configuration, email delivery, token signing/verification, Neon Data API behavior, database grants, RLS execution, Render environment variables, or isolation between actual Neon users.

The repository's SQL/source tests check the intended RLS policy structure. A real end-to-end acceptance run remains unverified until a dedicated disposable Neon validation identity and test credentials are provisioned on the isolated validation branch and then used for signup, signin, reload, signout and two-user RLS checks. Do not use unknown existing accounts or production user data for that purpose.

## CI setup

The browser workflow first runs the existing no-auth Data Studio/ML/Scientist checks, then rebuilds the client with non-routable mock URLs and runs this suite on a second local port. These test-only build values are not Render settings and must never be copied to a deployed service.
