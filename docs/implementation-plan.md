# Relay: an open-source, self-hosted workplace messenger

This is the user-approved implementation plan, preserved from the planning conversation on 2026-09-06. It defines the intended product and release requirements; it is not a claim that these features or gates are complete. Later explicit user decisions may amend it. Keep implementation progress and verification evidence in [release-gates.md](release-gates.md), and installation procedures in [operations.md](operations.md).

## 1. Product direction and architecture

Build relay for a single business with **25–250 employees**, targeting **100 concurrent users** on one modest Linux server. Preserve relay’s visual identity and use your Proxmox installation for the beta.

The first release includes company-wide and private channels, direct and group messages, threads, mentions, reactions, unread indicators, search, and encrypted file sharing. Company-wide channels are accessible to authenticated employees, never anonymous internet visitors.

Use this architecture:

| Component | Responsibility |
|---|---|
| Relay web client | Interface, message encryption/decryption, device verification, local search |
| Relay application service | Static assets, restricted API gateway, invitations, organization policies, administration |
| Matrix Synapse | Messaging, synchronization, accounts, devices, encrypted media and key-backup storage |
| PostgreSQL | Synapse data and a separate relay administration database |

- Build the client with React, TypeScript, Vite, and `matrix-js-sdk`, using its Rust-backed encryption implementation. Preserve the existing layout while replacing its global state and custom transport. [Matrix SDK documentation](https://matrix-org.github.io/matrix-js-sdk/)
- Use TypeScript and Fastify for the relay application service. Give it a dedicated, server-only Synapse administration credential.
- Replace the previous SQLite, custom password/session, and SSE implementation plan with Synapse’s supported account and synchronization mechanisms.
- Keep company administrators as ordinary Matrix accounts with relay administration roles. Administrative authority does not automatically grant room membership or message keys.
- Run one organization per installation. Disable federation, external guests, public enrollment, third-party identity-server discovery, and automatic URL previews.
- Start fresh; archive the existing MVP data offline. Calls, native desktop/mobile applications, federation, SCIM/LDAP provisioning, legal hold, and organization-wide plaintext exports are deferred.

## 2. Encrypted messaging and employee experience

### Encryption and device recovery

- Enable encryption when every conversation is created. Add a small Synapse policy module that requires encrypted messaging rooms and rejects plaintext message events, including requests from alternate clients. Metadata-only Matrix Spaces are exempt.
- Use SDK-provided cryptography, cross-signing, device verification, secret storage, and encrypted key backup. Do not implement a new encryption protocol.
- Require a recovery setup step: save a recovery key, confirm possession, and create an encrypted server-side key backup.
- Recover another device through the recovery key or an existing verified device. Do not silently reset encryption identities or suppress verification warnings.
- Explain that password recovery restores sign-in; message recovery requires encryption keys. Losing all verified devices and the recovery key can make history unrecoverable.
- Use one active SDK encryption instance per browser device, coordinated across tabs with Web Locks and BroadcastChannel. A second tab must not independently open the same crypto database. The SDK explicitly warns that concurrent instances can corrupt it. [Matrix SDK encryption guidance](https://matrix-org.github.io/matrix-js-sdk/)

### Conversation behavior

- Map channels and conversations to Matrix rooms, threads to Matrix thread relations, and unread state to supported receipts and markers.
- Default history access to messages from when an employee joined a room. Enforce membership and power-level rules at the homeserver.
- Retain incremental history loading, stable scroll position, reconnect recovery, and event-ID deduplication.
- Search decrypted history locally in a worker. Show which history has been indexed and provide an explicit action to load and search older messages. Do not upload plaintext search terms or build a plaintext server index.
- Persist encrypted timelines; keep decrypted search indexes in memory for the first release.
- Provide browser notifications while the application is running, with generic previews by default. Closed-browser push delivery is deferred.

### Files and privacy boundaries

- Encrypt files and thumbnails before upload, using Matrix’s attachment format. Default to a 25 MiB per-file limit, with configurable server storage quotas.
- Use authenticated media retrieval. Preview supported images safely; download other file types without executing or embedding active content.
- Do not promise server-side malware scanning of encrypted attachments.
- Explain the security boundary: servers still see metadata such as membership and timing; trusted clients see plaintext. E2EE does not prevent compromised endpoints or recipients retaining copies.
- Removing a member prevents future access and key sharing, but cannot erase already downloaded messages or keys.

## 3. Identity, onboarding, and business administration

### Passwords and optional SSO

- Use Synapse’s native local-password authentication and optional OpenID Connect integration. Avoid maintaining a second password database.
- Support one configured OIDC provider per installation initially. Require administrator provisioning of SSO accounts, mapped by provider and stable subject identifier; disable automatic account creation and email-based account merging.
- Support IdP back-channel logout where available. Document that disabling an IdP account alone does not necessarily revoke existing Matrix sessions; employee offboarding must also revoke relay access. [Synapse OIDC documentation](https://element-hq.github.io/synapse/latest/openid.html)
- Configure bounded access-token lifetimes and supported refresh behavior. Retain authenticated password change, device/session listing, logout, and logout-all.
- Provide a console bootstrap/recovery command and protect the last active organization administrator.
- Require fresh authentication for sensitive administration. SSO installations use the provider’s authentication requirements, including its MFA policy.

### Invitations

- Default to administrator-controlled onboarding.
- Use Synapse’s native single-use registration tokens for local-account invitations, with a seven-day expiry. Registration is permitted only through the configured token flow. [Synapse registration-token documentation](https://element-hq.github.io/synapse/develop/usage/administration/admin_api/registration_tokens.html)
- Administrators create, privately share, inspect status, and revoke invitations. Tokens travel in link fragments and are excluded from application logs.
- Allow an administrator to enable member invitations as an organization policy. When enabled, retain the previously chosen three lifetime credits per member; outstanding invitations reserve credits, and completed registrations consume them.
- Keep the relay invitation ledger separate from Synapse’s authoritative redemption state. Reconcile pending operations after failures so retries cannot create additional valid invitations or overspend credits.
- Provide an organization-wide invitation pause, including enforcement during account creation.
- Keep admin-assisted local-password recovery links, with single use and a 30-minute lifetime. Recovery must never generate or disclose message-recovery keys.

### Administration and interfaces

- Organization administrators manage employees, roles, invitation policy, account recovery, storage limits, and service health. Channel owners manage their room’s membership and moderation.
- Offboarding revokes sessions, prevents new sign-ins and invitations, removes room access, and invalidates unused invitations. Reactivation requires explicit administrator action.
- Preserve audit records for administrative actions, provisioning, authentication outcomes, and device revocation. Exclude message contents, passwords, access tokens, and recovery secrets.
- Use Matrix APIs for login, rooms, messages, media, synchronization, and cryptography. Add relay-specific `/api/admin/*`, `/api/invitations/*`, recovery, and health interfaces only for business controls.
- Validate the caller’s live Matrix identity and relay permissions on every management request. Never expose a generic Synapse admin proxy.
- Account reset and administration must not offer impersonation as a way to recover encrypted history.
- Retain message history until deletion for the first release. Do not claim enforceable deletion from recipient devices or immutable compliance auditing.

## 4. Packaging, Proxmox beta, and open-source distribution

### Portable installation

- Publish Docker Compose packaging containing relay, Synapse, and PostgreSQL, with persistent media, configuration, and database volumes. A customer-supplied HTTPS reverse proxy fronts the application.
- Provide an equivalent native Debian/systemd recipe for your new unprivileged Proxmox LXC. Use the same application builds, policy module, migrations, and configuration definitions.
- Begin capacity testing with **4 vCPUs, 8 GB RAM, and 100 GB expandable storage**. Treat these as a proposed test baseline, not a proven hardware requirement.
- Messaging and encryption must operate without a relay-hosted cloud service. External SSO is optional; telemetry and external error reporting are disabled by default.

### Your beta deployment

- Preserve Cloudflare DNS-only operation and existing Nginx Proxy Manager with browser-trusted HTTPS.
- Forward NPM to relay’s private application port. The application gateway forwards only approved Matrix client, media, and SSO routes to Synapse.
- Keep PostgreSQL, Synapse administration, federation endpoints, metrics, and management interfaces inaccessible from the public internet.
- Replace the old SSE-specific proxy recipe with Matrix long-polling, authenticated-media, upload-size, and timeout settings.
- Apply strict proxy-header trust, request limits, upstream authentication throttling, upload quotas, and connection limits. Use parameterized database access and a strict content security policy with self-hosted assets.
- Run services without root privileges, pin releases and dependencies, and publish upgrade and rollback instructions.

### Operations and licensing

- Back up PostgreSQL, encrypted media, Synapse signing/configuration secrets, relay policies, and encrypted user key backups as a coordinated set. Encrypt operator backups and test restoration.
- Retain seven daily and four weekly backups, including an off-host copy. Document that server backups alone cannot recover employee-held encryption keys.
- Publish relay-owned code under **Apache 2.0**, including the administration service and deployment tooling. Preserve upstream licenses and satisfy Synapse’s AGPL source and notice obligations. [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0), [Synapse license](https://github.com/element-hq/synapse/blob/develop/LICENSE-AGPL-3.0)
- Include a security-reporting policy, contribution guide, dependency inventory/SBOM, automated checks, release notes, and a supported-version policy.
- Keep all features in this plan available in the open-source distribution, including SSO and administration.

## 5. Implementation sequence and release gates

### Milestone 1 — Prove the encrypted foundation

Create the Synapse/PostgreSQL development stack, minimal relay client, and policy module. Prove two employees can exchange encrypted messages and files, verify a second device, recover history using a recovery key, and reconnect without losing persisted messages.

Inspect stored events and media to confirm message/file plaintext is absent. Verify that plaintext submissions and external-room invitations are rejected through direct API calls.

### Milestone 2 — Complete workplace messaging

Implement channels, private/group conversations, threads, mentions, unread indicators, local search, file handling, device management, and recovery onboarding. Preserve desktop/mobile accessibility and scrolling behavior.

### Milestone 3 — Add business controls

Implement local invitations, optional OIDC, organization roles, member-invitation policy, offboarding, account recovery, audit records, and operational limits. Verify all authorization rules directly against APIs, not only through hidden UI controls.

### Milestone 4 — Package and operate the beta

Exercise both a clean Compose installation and the native LXC installation behind NPM. Test upgrades, certificate renewal, backup restoration, unavailable dependencies, disk exhaustion, and rollback.

Required acceptance scenarios:

- Anonymous users, former employees, and unauthorized room members cannot obtain protected data or future message keys.
- Invitation replay, concurrent redemption, revocation during signup, quota exhaustion, and interrupted provisioning behave correctly.
- Password reset without recovery material cannot decrypt prior history; verified-device and recovery-key restoration can.
- Multiple tabs, device loss, changed encryption identities, and missing keys produce clear recovery flows without silent crypto resets.
- Search covers only locally available authorized history and never sends plaintext search content to the server.
- Server and client logs contain no message plaintext, file plaintext, credentials, or recovery secrets.
- SSO provisioning cannot claim an existing account through a matching email address.
- One hundred concurrent clients sustain a one-hour messaging and file workload without lost persisted messages or steadily increasing memory; ordinary text delivery reaches the recipient within two seconds at the 95th percentile on the documented test network.
- Restoring the server preserves encrypted conversations and permits a user holding valid recovery material to restore access.

Launch the Proxmox beta with 5–10 employees first. Expand after the encryption, offboarding, backup, and resource-use gates pass; publish measured hardware guidance with the first business-ready release.
