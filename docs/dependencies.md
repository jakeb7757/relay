# Dependencies and distribution

`package-lock.json` pins the JavaScript dependency tree. `npm run sbom` produces `docs/sbom.json` (CycloneDX). Container recipes pin release tags; record verified image digests in each release manifest before publication. Tags alone are not a reproducible image provenance guarantee.

| Component | Version source | License / source |
|---|---|---|
| Relay | package.json | Apache-2.0, this repository |
| Matrix JS SDK | package-lock.json | Apache-2.0, https://github.com/matrix-org/matrix-js-sdk |
| Matrix Rust crypto WASM | package-lock.json | Upstream notices in the npm package / SBOM |
| Attachment encryption | package-lock.json | Apache-2.0, https://github.com/matrix-org/matrix-encrypt-attachment |
| React, Fastify, Vite | package-lock.json | MIT, respective upstream packages |
| Synapse | deploy/Synapse.Dockerfile | AGPL-3.0, https://github.com/element-hq/synapse/tree/v1.160.0 |
| PostgreSQL | deploy/compose.yaml | PostgreSQL License, https://www.postgresql.org/about/licence/ |
| Node / Debian images | deploy/Dockerfile | Preserve image component notices and inventories |

Before distributing an image, generate an image SBOM as well as the npm SBOM, retain all notices, and ship the corresponding Synapse source for the pinned release plus any patch, build recipe, and installation instructions. Provide that source alongside downloads and through an installation's source link. The Relay policy is a separate Apache-2.0 module; the upstream Synapse server remains AGPL. No Synapse source bundle has been published from this workspace.

Use the official [Matrix SDK crypto documentation](https://matrix-org.github.io/matrix-js-sdk/) for storage and recovery changes, and the [Synapse module callback contract](https://element-hq.github.io/synapse/latest/modules/third_party_rules_callbacks.html) for the policy. The event-rule interface is experimental; qualify every Synapse upgrade against the direct API policy tests.
