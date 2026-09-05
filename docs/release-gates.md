# Release qualification

This is a development preview. Checked boxes below refer only to local automated checks, not deployed behavior. No beta has been launched and no capacity results are claimed.

## Local checks

- [x] TypeScript client and server compile; Vite emits self-hosted WASM and worker assets.
- [x] HTTP route tests reject anonymous/admin/service/disabled-account misuse using a mock homeserver and mock database.
- [x] Policy unit tests reject plaintext timeline events, external users, encryption downgrades, and history exposure.
- [x] Attachment ciphertext round trip and corruption rejection using the upstream attachment library.
- [x] In-memory search scope, replacement, deduplication, and clearing tests.
- [x] Invitation ledger encryption round trip and tamper rejection.
- [ ] PostgreSQL-backed transaction and concurrency test execution. A gated integration test is included; set `TEST_DATABASE_URL` to an isolated test database. It is skipped locally and configured to run in CI.
- [x] Desktop/mobile login, rejected-login password clearing, invitation/recovery navigation, and browser encryption of files/thumbnails.
- [ ] Full browser accessibility, scroll anchoring, and long-history regression tests.

## Encrypted foundation: must pass before inviting real employees

Use two employees and three independent browser profiles against the packaged Synapse version. Record the network, release digests, and test artifacts without secrets.

1. Send text and a distinctive file; inspect Synapse event JSON and stored media for the absence of the test plaintext. Persist and restart both server and browsers; verify identical event IDs and contents after decryption.
2. Verify another device with matching SAS; reject a mismatched SAS. Recover an empty browser with the saved recovery key. Reset the password without that key and prove prior messages remain unreadable.
3. Make direct client API requests bypassing Relay's UI to submit plaintext, create unencrypted rooms, invite an external Matrix user, request world-readable history, and downgrade encryption. All must fail or create an encrypted/joined-history room as appropriate.
4. Open two tabs sharing a device. Exactly one owns the crypto database; the other must display a clear retry screen. Close/reopen the owner, test reload and back/forward cache, and inspect storage for plaintext. No silent identity reset is permitted.
5. Remove a member; verify future session keys are rotated and neither a revoked token nor an old device obtains future ciphertext through authenticated APIs. Existing recipient copies are outside the deletion boundary.

## Workplace and administration

- [ ] Verify threads across paginated history, mentions, receipts/unread badges, reaction toggling, reconnect deduplication, and scroll preservation.
- [ ] Confirm search requests never leave the device, removed rooms disappear from the memory index, and loading older history updates indexed coverage.
- [ ] Verify authenticated encrypted media, 25 MiB enforcement, safe image preview behavior, and storage quota exhaustion. Raster thumbnails are encrypted before upload and previews are decoded/re-encoded as PNG. Aggregate uploads reserve database quota before upload; uncertain failures retain their reservation. Apply a filesystem quota as an additional physical limit during testing.
- [ ] Race invitation issuance, replay, redemption, revoke, pause, and offboarding. Inject process termination before/after remote token creation. Exactly three member credits can be reserved/consumed. Test direct internal Synapse access too: the module's final registration callback and the eventual Synapse commit are separate operations, so the private listener must remain inaccessible to clients. Closing this race without relying on gateway serialization is an outstanding hardening requirement.
- [ ] Test interruption between password-link consumption and reset; replay must fail and a new administrator-issued link must recover sign-in without generating message keys.
- [ ] Offboard during `/sync` long polling and file downloads. Currently issued requests may finish; prove new requests and new sessions fail. Retry interrupted deactivation until Synapse room removal completes.
- [ ] Reactivation with explicit administrator authorization. The implementation restores the employee as a member with a random replacement password; issue a new recovery link, and restores the recorded stable SSO subject for an SSO employee, or fails if that mapping is missing.
- [ ] Provision one OIDC provider by stable subject; matching emails must never claim an existing account. Exercise callback, fresh admin UIA, cross-signing UIA, provider MFA, and back-channel logout. Configuration and wiring have not been tested with an IdP.
- [ ] Exercise authorization using direct HTTP for every role transition and last-admin race.
- [ ] Inspect all logs and operator backups for credential/plaintext leakage. Gateway sign-in outcomes, device deletion, and management actions are audited. Synapse-internal authentication outcomes and direct internal console changes are not all represented in the Relay audit table.

## Operations and performance

- [ ] Fresh Compose install, native Debian/LXC install, NPM TLS renewal and Matrix long polling.
- [ ] Coordinated encrypted backup restore with a user holding valid recovery material.
- [ ] Unavailable PostgreSQL/Synapse, disk exhaustion, interrupted migration, upgrade and rollback.
- [ ] 100 simultaneous clients, one hour of text and files, no lost persisted messages or steadily growing memory, p95 text delivery below two seconds on the documented network.
- [ ] Dependency/image security scan, image SBOM, published upstream source/notice bundle, private security reporting enabled, version support policy published.

Start with 5–10 beta employees only after encryption, offboarding, backup and resource gates pass. The proposed 4-vCPU / 8-GB / 100-GB baseline is unmeasured. Calls, native applications, push while closed, federation, SCIM/LDAP, legal hold and plaintext organization exports remain out of scope as planned.
