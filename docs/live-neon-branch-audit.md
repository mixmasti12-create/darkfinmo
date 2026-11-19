## Live Render-to-Neon branch mapping

The manual/after-merge workflow `.github/workflows/live-neon-branch-audit.yml` downloads the public HTML and referenced JavaScript assets from the two DarkFinMo Render deployments. It only compares the compiled Neon Auth hostname against the known validation and default-branch hostnames.

The workflow reports the branch label only. It does not print full endpoint URLs, access tokens, credentials, user identities, or any account data. It never signs in, creates users, writes database rows, or changes Render/Neon settings.

This establishes which Neon Auth branch a built deployment references. It does not by itself prove real authentication or Data API connectivity; those require a separate disposable-account test on the isolated validation branch.

## Verified mapping (2026-11-19)

The first live run found that `darkfinmo-react-validation.onrender.com` is built against Neon `main`, while `darkfinmo-preview.onrender.com` is built against the isolated Neon validation branch. Despite the service names, only the latter is suitable for test writes. The workflow therefore treats the preview-to-validation mapping as the required safety condition and emits a notice if the legacy validation service maps to the default branch.
