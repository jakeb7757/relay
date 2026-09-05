# Installation and operations

The files are an unqualified deployment recipe. Complete `release-gates.md` before using real employee data. This workspace has no Docker daemon or PostgreSQL server; neither installation recipe has been executed here.

## Fresh Docker Compose installation

Use a Linux Docker/Compose host. Start testing at 4 vCPUs, 8 GB RAM, and 100 GB expandable storage. This is a test allocation, not a proven requirement.

1. Move `archive/mvp` and the old `.data` directory to an encrypted offline operator archive. They are excluded from builds and version control; this implementation never reads or serves them. No Matrix import is performed.
2. From the repository root run `python3 scripts/configure.py chat.example.com`. It refuses to overwrite existing configuration, creates separate Synapse and Relay PostgreSQL users/databases, and generates private secrets. Keep `deploy/.env` and `deploy/generated` backed up. The generated files inside the private 0700 directory are readable by their container users through individual bind mounts.
3. Build: `docker compose --env-file deploy/.env -f deploy/compose.yaml build`. Record the resolved image digests. Replace the image tags with reviewed digest pins in the release manifest before distributing.
4. Initialize Synapse volume ownership once: `docker compose --env-file deploy/.env -f deploy/compose.yaml run --rm --no-deps --user 0 --entrypoint chown synapse -R 991:991 /data/keys /data/media_store`. This is an operator initialization task; the running services use non-root users. Verify the PostgreSQL volume is writable by the image's `postgres` user as well.
5. Start dependencies: `docker compose --env-file deploy/.env -f deploy/compose.yaml up -d postgres synapse`. Inspect startup privately. Synapse request logging is deliberately discarded; temporarily enabling debug logging risks tokens and event content.
6. Create a dedicated Synapse service administrator using the native console tool: `docker compose --env-file deploy/.env -f deploy/compose.yaml exec synapse register_new_matrix_user -c /data/homeserver.yaml http://localhost:8008`. Choose a unique service username and a strong password, and answer yes to the Synapse-admin question. Use an interactive local-only login to obtain its access token; do not put the password or token in command arguments, shell history, or a transcript. Put that token into `SYNAPSE_ADMIN_TOKEN` in `deploy/.env`. The gateway rejects the service token as an employee credential.
7. Create the initial employee with the same console tool, answering **no** to Synapse administrator. Use `docker compose --env-file deploy/.env -f deploy/compose.yaml run --rm relay node dist/scripts/bootstrap.js @owner:chat.example.com` to assign the separate Relay administrator role. Console recovery can assign this role to an active ordinary account; it never accesses message keys.
8. Start Relay: `docker compose --env-file deploy/.env -f deploy/compose.yaml up -d relay`. Point a customer-managed HTTPS reverse proxy to its private port. If NPM runs on another machine, set `RELAY_BIND` to the host's private address and firewall TCP 3000 to NPM's source address only. PostgreSQL and Synapse publish no host ports. Leave Cloudflare DNS-only.
9. Merge `deploy/nginx-http.conf` into NPM’s `http_top.conf`, then apply `deploy/npm-location.conf` to the NPM host; configure exact trusted proxy IPs. Synapse's private listener accepts forwarded IPs solely from the gateway network. Never expose it directly: its admin API and alternative paths are not protected by Relay's gateway.
10. Sign in, save/confirm an encryption recovery key, and complete encrypted backup setup. Administrators authenticate again in Organization, unpause invitations, then create and privately share a single-use link. Do not share a link through this agent unless explicitly authorized.

The server-only access token is a bounded Synapse session, not a permanent magic credential. Rotate it before expiry using a console login and update/restart Relay. This service-account rotation is currently manual. An expired token makes administration fail closed. Do not use a company administrator's own Matrix token for this purpose.

## Native Debian / Proxmox unprivileged LXC

Use a new unprivileged Debian LXC, the same Node 24 build, pinned Synapse 1.160.0, PostgreSQL 17, and a dedicated `relay` system user. Install Synapse from its official package or a dedicated virtual environment; install the exact reviewed version and its PostgreSQL driver. The application does not require nested Docker.

1. Build with `npm ci && npm run build`. Install `dist`, production `node_modules`, `package.json`, and `package-lock.json` under `/opt/relay/releases/0.2.0`; point `/opt/relay/current` to it. The service user must only read application code.
2. Generate configuration with the same `scripts/configure.py`. Run the generated `init.sql` as the local PostgreSQL operator. Restrict PostgreSQL to the local socket/loopback and local roles. Change database hostnames from `postgres` to `127.0.0.1` in both configurations; keep the separate databases and C locale.
3. Install `synapse/relay_policy.py` into the Synapse Python environment. Adjust Synapse paths to `/var/lib/matrix-synapse/{keys,media_store}`, `/etc/matrix-synapse/log.config`, and the module's Relay URL to `http://127.0.0.1:3000`. Bind Synapse only to `127.0.0.1:8008`. Own data directories with the Synapse service account and secret configuration with root/service-readable permissions.
4. Install Relay settings as root-owned `/etc/relay/relay.env` (0600), including `SYNAPSE_URL=http://127.0.0.1:8008`, `HOST=<LXC private IP>`, and the same secrets. Use the native Synapse console commands for the service account and first ordinary employee. Run `node dist/scripts/bootstrap.js @owner:chat.example.com` with this environment loaded securely.
5. Install `deploy/relay.service` into `/etc/systemd/system/relay.service`, reload systemd, and enable/start it after PostgreSQL and Synapse. Use the same migrations: Relay runs its idempotent schema initialization at startup.
6. NPM forwards to the LXC private IP:3000. Firewall that port to NPM only. Do not publish 8008 or 5432. Keep browser-trusted HTTPS and DNS-only Cloudflare.
7. Apply a storage quota to the encrypted media filesystem/dataset and monitor free space. The 25 MiB per-file limit is enforced in browser, gateway, and Synapse. The application admits at most four concurrent uploads before body buffering; excess requests receive a retry response. Organization administrators can set an aggregate upload quota. Ciphertext byte reservations are durable before upload; failed or ambiguous uploads retain quota until operator reconciliation. This is an upload ledger, not a measurement of physical PostgreSQL/media disk usage.

## Optional OIDC

One provider is supported by the wiring. Its callback/UIA integration has not been exercised against an actual IdP. Retain local console recovery.

In Synapse configuration add one `oidc_providers` entry:

```yaml
oidc_providers:
  - idp_id: workplace
    idp_name: Workplace
    issuer: https://idp.example.com
    client_id: relay
    client_secret: OPERATOR_MANAGED_SECRET
    scopes: [openid, profile]
    enable_registration: false
    allow_existing_users: false
    backchannel_logout_enabled: true
    authorization_endpoint_params:
      prompt: [login]
      max_age: ['0']
    user_mapping_provider:
      config:
        subject_claim: sub
        localpart_template: '{{ user.sub }}'
        display_name_template: '{{ user.name | default(user.sub) }}'
sso:
  client_whitelist: ['https://chat.example.com/']
```

Set Relay `OIDC_ISSUER=https://idp.example.com`. Synapse needs outbound access to that issuer; for Compose add the `edge` network to Synapse with an explicit override and restrict egress using host firewall policy. Federation remains disabled. Use the provider's actual authorization origin if different; the current gateway only allows redirects to Relay and the configured issuer origin.

Provision each new account with `OIDC_SUBJECT` set privately and `node dist/scripts/provision-sso.js @employee:chat.example.com`. The command refuses to link an existing Matrix account and stores the `oidc-workplace` provider/stable-subject pair through Synapse's admin API. It does not map email addresses. Operator provisioning races/interrupted retries must be qualified before enabling SSO.

Register callback `https://chat.example.com/_synapse/client/oidc/callback` and back-channel logout `https://chat.example.com/_synapse/client/oidc/backchannel_logout`. Enable the IdP's MFA and fresh-authentication policy. Synapse login-via-existing-session is configured to require UIA; the administration flow exchanges its one-use login token and immediately destroys the temporary session. Device revocation also supports the provider UIA popup. SSO accounts cannot use Relay local-password recovery or password change to bypass provider authentication.

Disabling an IdP account alone may not revoke Matrix access. Always offboard the employee in Relay, which blocks new gateway requests and requests Synapse deactivation. Repeated offboarding requests complete an interrupted operation. Synapse removes room memberships asynchronously; prove completion before declaring the offboarding gate passed.

## Backups and restoration

`bash scripts/backup.sh` creates a coordinated Compose backup. Configure an **off-host** Restic repository and operator-controlled `RESTIC_PASSWORD_FILE` first. The script stops writers, dumps both PostgreSQL databases, copies encrypted media/signing/configuration secrets, restarts previously running services, and stores the set encrypted. It retains seven daily and four weekly snapshots. Temporary staging is mode 0700; after a failed backup, protect and remove it once investigated. Restic's encryption password is an operator secret and must be recoverable outside the server.

For native installs perform the same steps with `systemctl stop relay matrix-synapse`, `pg_dump -Fc` for both databases, and the configured data paths. Back up the **entire set**, including encrypted Matrix room-key backups inside Synapse's database. Do not rely on separate independently timed database/media copies.

Test restoration on an isolated server, never over the running original:

1. Restore one complete encrypted snapshot with Restic. Verify its integrity and permissions.
2. Recreate the exact versions and database roles from the saved configuration. Restore each dump into an empty corresponding database using `pg_restore --exit-on-error --no-owner` under its database owner.
3. Restore media, signing keys, Relay secret, policies, and Synapse configuration. Correct path/ownership differences. Keep the same Matrix server name and signing identity.
4. Start dependencies and Relay behind an isolated trusted HTTPS hostname. Do not allow simultaneous original/restored writers under one server name.
5. A test employee with valid recovery material must restore history and exchange a new encrypted message. Compare persisted event IDs and ciphertext; record the result without secrets.

Server backups alone cannot recover a lost employee recovery key and all lost verified devices.

## Upgrade and rollback

Pause invitations and stop writers. Take and verify a coordinated backup; record image digests, lockfile, schema versions, and config. Read upstream Synapse release notes and migrations. Test the upgrade on a restored isolated copy first, including the policy module and browser recovery. Deploy a new immutable app release and restart; monitor health, event delivery, disk and memory.

The current Relay schema initialization is additive. Future destructive schema changes require numbered migrations and an explicit rollback plan. Do not downgrade Synapse against an already-upgraded database unless upstream explicitly supports it. Roll back by restoring the complete pre-upgrade set and prior app/server versions, accepting any post-backup data loss only with operator authorization. Do not replace just the database while keeping newer signing/configuration state.

No production-supported version is declared. Until qualification, support covers development fixes on this preview only. The first supported release must publish security maintenance dates and measured hardware guidance.

## Local verification record

The development workspace passed the TypeScript/Vite build, seven Node API/search/attachment tests, nine Python policy/configuration tests, and the Playwright browser smoke test. The PostgreSQL invitation concurrency test was skipped because `TEST_DATABASE_URL` was absent. `npm audit --omit=dev` reported zero known vulnerabilities for the installed lockfile. These checks do not prove homeserver interoperability or production security. The browser test uses mocked sign-in failures and actual browser attachment encryption, not a live Matrix conversation.

For the browser check, install Playwright Chromium (`npx playwright install chromium`) and run `npm run test:browser`. The API test starts an ephemeral loopback mock homeserver. Run the gated database test only against an isolated disposable PostgreSQL database: it changes organization policy and creates synthetic employees/invitations.
