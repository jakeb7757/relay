# Contributing

Use Node 24 and Python 3. Run `npm ci`, `npm run build`, and `npm test`. Keep the package lock and exact dependency versions. Use test accounts and synthetic contents; never commit `.data`, `archive`, deployment secrets, access tokens, or recovery keys.

Relay-owned contributions are Apache-2.0. Preserve third-party notices. Changes to encryption must use the Matrix SDK; do not create cryptographic protocols or bypass verification warnings. Changes to gateway authorization, policy callbacks, invitations, or offboarding need direct API tests and the relevant live release gates.

Keep browser plaintext transient, render messages as text, and redact logs by construction. Document migrations and rollback limits. PRs should explain the behavior change, checks run, and unresolved release gates. Security reports belong in the private reporting flow described in `SECURITY.md`.
