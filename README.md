# relay

A self-hosted workplace messenger for one organization, built with React, TypeScript, Matrix JS SDK, Fastify, Synapse, and PostgreSQL. Relay retains its quiet green-and-cream interface while replacing the anonymous plaintext MVP with employee accounts and Matrix encryption.

**Development preview: the full implementation plan is not yet release-qualified.** The code builds and local boundary tests pass. Real homeserver encryption/recovery, invitation races, SSO, deployment restoration, and 100-user capacity tests remain open. See [the explicit release gates](docs/release-gates.md) for outstanding implementation and verification work.

The [implementation plan](docs/implementation-plan.md) preserves the approved architecture, product scope, milestones, and acceptance criteria. Future coding sessions should start with [AGENTS.md](AGENTS.md) for repository guidance and the current handoff.

## Develop

```sh
npm ci
npm run build
npm test
# With Playwright Chromium installed:
npm run test:browser
```

Generate a fresh service configuration with `python3 scripts/configure.py chat.example.com`, then follow [installation and operations](docs/operations.md). The application requires Synapse and PostgreSQL; it does not fall back to anonymous access. `npm run dev` serves the Vite client on loopback and proxies APIs to `npm run dev:server` on port 3000. Load the environment from your private configuration and set `RELAY_ORIGIN=http://localhost:5173` for local Vite development.

## Implemented paths

- Rust-backed Matrix crypto, IndexedDB storage, single-tab crypto ownership, recovery-key confirmation, encrypted key-backup setup/restoration, and SAS device verification.
- Company/private channels, direct/group conversations, threads, mentions, reactions, receipts, incremental history, and worker-based local search.
- Encrypted attachments/thumbnails with authenticated retrieval, safe raster previews, a 25 MiB file limit, and aggregate upload quotas. Other files are downloaded without active-content embedding.
- Local-password sign-in, optional provisioned OIDC wiring, device/account controls, employee roles, invitation ledger/reconciliation, single-use password-recovery links, and deny-first offboarding.
- Restricted Matrix gateway, server-side encrypted-room policy, private service credentials, Compose/systemd recipes, backup tooling, and release documentation.

Existing MVP code and JSON were copied into a local ignored `archive/mvp` directory. It is not served, bundled, or imported. Move this and the original `.data` to your encrypted offline archive before deployment.

Relay-owned code is [Apache-2.0](LICENSE). Synapse retains its AGPL license; see [distribution obligations and dependency inventory](docs/dependencies.md), [security reporting](SECURITY.md), and [contributing](CONTRIBUTING.md). All implemented features, including administration and SSO wiring, are included in this source distribution.
