# Working on Relay

## Read first

- [docs/implementation-plan.md](docs/implementation-plan.md): the approved product scope, architecture, milestones, and acceptance criteria. Treat it as the source of intended behavior, subject to later explicit user decisions.
- [docs/release-gates.md](docs/release-gates.md): implementation gaps and verification status. Unchecked gates remain open even if corresponding code exists.
- [docs/operations.md](docs/operations.md): installation, bootstrap, SSO, backups, and rollback procedures.
- [README.md](README.md), [CONTRIBUTING.md](CONTRIBUTING.md), and [SECURITY.md](SECURITY.md): development commands and contribution/security boundaries.

Keep requirements separate from evidence. Update the release gates and operations guide as work is verified; amend the implementation plan when the user changes requirements. Do not silently reduce the plan to match the current code.

## Handoff recorded 2026-09-06

Relay 0.2.0 is a development preview. The previous implementation session recorded a passing build, 16 local Node/Python checks, browser smoke tests, and a production dependency audit reporting no known vulnerabilities. The PostgreSQL integration test was skipped because no test database was available. These are historical results, not checks performed by the current session or proof of production readiness.

The full plan is not complete. Live Matrix messaging/recovery, SSO, deployment/restore, concurrency, and performance qualification remain open. Re-read the release gates and actual code before making readiness claims.

The agreed next phase is an isolated test deployment with dummy accounts. The user's intended beta environment is a fresh unprivileged Debian LXC on Proxmox, behind existing Nginx Proxy Manager, with Cloudflare DNS-only and trusted HTTPS. Use the native LXC recipe for that path; Compose is also a required distribution/test path. The 4-vCPU / 8-GB / 100-GB allocation is an unmeasured test baseline. Start with local-password accounts and validate encrypted recovery before adding SSO or real employees.

The user discussed cloning the repository onto the LXC. No commit, push, remote URL, server access, or completed deployment was established in that conversation. Inspect current Git/environment state rather than assuming source has been published or services installed. Do not store credentials or connection secrets in this file.

## Architecture and code map

- `client/`: React/TypeScript interface, Matrix SDK integration, recovery/verification, encrypted attachments, in-memory search worker. Preserve Relay's green-and-cream visual identity, responsive layout, and scrolling behavior.
- `server/`: Fastify service, restricted Matrix gateway, live identity/role checks, PostgreSQL management schema, invitations and other business controls.
- `synapse/relay_policy.py`: homeserver policy enforcing encrypted rooms, local membership, joined history, and final invitation-policy checks.
- `deploy/` and `scripts/`: container/systemd packaging, configuration generation, bootstrap/provisioning, and backup tooling.
- `tests/`: API boundary, crypto attachment, search, policy, configuration, browser smoke, and optional PostgreSQL integration checks.

## Requirements to preserve

- One organization per installation. No anonymous company-channel access, federation, guests, open enrollment, external identity discovery, or automatic URL previews.
- Use Matrix's supported APIs and SDK cryptography. Do not restore the old JSON/SQLite/custom-password/session/SSE design or invent an encryption protocol.
- Require encrypted conversations and files, recovery-key confirmation, encrypted backup, and explicit device verification. Never silently reset encryption identities, suppress verification warnings, or let two tabs independently open the same crypto database.
- Keep decrypted search indexes in memory in the worker. Never upload plaintext search terms, persist a plaintext server search index, or log messages, credentials, file contents, or recovery secrets.
- Relay administrator roles are separate from Synapse administration. Keep the dedicated Synapse admin credential server-only, check live identity and permissions on management requests, protect the last active administrator, and do not expose a generic admin proxy or impersonation recovery.
- Preserve single-use native registration tokens, invitation credit reservations/reconciliation, organization pause, explicit offboarding/reactivation, and local-password recovery without access to message keys.
- Provision SSO by provider plus stable subject; never merge by matching email or provide a local-password bypass for SSO accounts.
- Keep Synapse/PostgreSQL private, trust only configured proxy addresses, and enforce authenticated media, upload limits, and a strict CSP with self-hosted assets.
- Preserve Apache-2.0 for Relay-owned code and upstream notices/source obligations. All planned features remain in the open-source distribution.

## Verification and working practices

- Use the pinned lockfile and the Node version in the deployment recipe. Run checks appropriate to the change: `npm run build`, `npm test`, and `npm run test:browser` for relevant browser changes. Playwright Chromium must be installed for the browser test.
- Set `TEST_DATABASE_URL` only to an isolated disposable PostgreSQL database. Its integration test changes policy and creates synthetic records. Report skipped tests explicitly.
- Mock-server and browser smoke tests do not establish live Synapse interoperability. Verify security boundaries directly through APIs, and record live recovery, restore, concurrency, and load-test evidence before checking off their gates.
- For documentation-only changes, check references and consistency; an application test rerun is not required.
- Never commit or publish `.data/`, `archive/`, `.env` files, generated deployment secrets, access tokens, or recovery material. The ignored local `archive/mvp` is a copy of the old MVP; it has not been proven to be an offline archive. Do not read or import old employee data to populate the new app.
- Keep dependency pins, SBOM, release notes, and operational instructions consistent when changing their inputs. Do not claim a deployment, backup restoration, commit, push, or release happened without evidence.
- Continue authorized work autonomously. This file adds no blanket approval requirement for ordinary edits, checks, or deployment preparation; follow the current user's scope and the environment's actual permissions.

## Branches and pull requests

- Before creating any new branch, always run `git switch main` followed by `git pull`. Create the branch from the updated `main` only after both commands succeed.
- Start each phase on its own Git branch from the latest `main`. Keep the work for that phase on that branch.
- When work on any branch is complete, run the relevant checks, commit the changes, push the branch, and open a pull request against `main` for review. Do this without asking for separate approval to push or open the PR.
- Include a summary of the changes, verification results, and any known limitations in the PR. Share the PR link with the user.
- Pull requests are the user's decision boundaries. Leave each PR open for the user to review and decide whether to merge. Wait for the user's decision before starting the next phase.
