<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# api

The client Worker. It checks every client and share link on every request and serves client galleries from the private bucket. How galleries are made and links minted is in [DEVELOPING.md](../DEVELOPING.md#client-galleries).

| File | What it holds |
| :--- | :------------ |
| `src/index.ts` | The routes |
| `src/token.ts` | Signing and checking tokens, shared with the gallery task |
| `src/links.ts` | The revoked list and the share records in KV |
| `src/gallery.ts` | `gallery.json`'s shape and the bucket's layout |
| `wrangler.jsonc` | The Worker's bindings, for production and dev |
| `tests/` | Every route against an in-memory bucket and KV namespace |
