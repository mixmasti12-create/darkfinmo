## Live Render-to-Neon branch mapping

The manual/after-merge workflow `.github/workflows/live-neon-branch-audit.yml` downloads the public HTML and referenced JavaScript assets from the two DarkFinMo Render deployments. It only compares the compiled Neon Auth hostname against the known validation and default-branch hostnames.

The workflow reports the branch label only. It does not print full endpoint URLs, access tokens, credentials, user identities, or any account data. It never signs in, creates users, writes database rows, or changes Render/Neon settings.

This establishes which Neon Auth branch a built deployment references. It does not by itself prove real authentication or Data API connectivity; those require a separate disposable-account test on the isolated validation branch.
