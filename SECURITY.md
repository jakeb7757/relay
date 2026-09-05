# Security reporting

Relay 0.2.0 is a development preview, not an approved business deployment. Do not send message contents, access tokens, password recovery links, or encryption recovery keys in bug reports.

Before publishing this repository, enable GitHub private vulnerability reporting. Use the repository's **Security → Report a vulnerability** control for private reports. If it is unavailable, contact the installation operator privately; do not open a public exploit report containing employee data. A public reporting address and response-time commitment have not yet been established.

Include the affected version, a minimal reproduction using test accounts, and the impact. Maintainers should acknowledge privately, reproduce, coordinate a fix, and publish an advisory with an upgrade path. There are no production-supported versions until the release gates in `docs/release-gates.md` pass.

## Trust boundaries

TLS protects transport. Matrix encrypts message content and attachments on devices; Synapse still holds room metadata, membership, timing, encrypted backups, and ciphertext. Reaction keys and room titles/topics are Matrix metadata and are not confidential. Operators and recipients can retain data. Compromised endpoints and hostile web-client updates can expose plaintext. Account/password recovery does not recover encryption keys.

No telemetry, remote fonts, external analytics, automatic URL previews, public media downloads, or plaintext server search are enabled. Encrypted files cannot be scanned for malware by the server. Downloaded files require normal endpoint protections.
