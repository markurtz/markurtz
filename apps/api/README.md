<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/api

The client Worker: it checks every client and share link on every request and serves client galleries from the private bucket. How galleries are made and links minted is in [DEVELOPING.md](../../DEVELOPING.md#client-galleries).

## Tasks

```bash
mise run api:serve        # the Worker on this machine, with the dev bindings and no real data
mise run api:test         # in memory, in the Workers runtime, then the client pages in a browser
mise run api:build        # the bundle a deploy would send, in apps/api/dist
```

`api:format`, `api:lint`, `api:scan`, `api:setup` and `api:clean` do what they do everywhere. Nothing here deploys: `wrangler deploy` runs in the workflows.

## Files

| File                 | What it holds                                                                                              |
| :------------------- | :--------------------------------------------------------------------------------------------------------- |
| `src/index.ts`       | The routes: opening a link, its photos and zip, making, listing and deleting shares, and the share page    |
| `src/links.ts`       | The client links, revoked links and shares in KV, and the limit on new shares                              |
| `src/page.ts`        | The share page: the site's own page with the gallery's preview written into its head                       |
| `wrangler.jsonc`     | The Worker's bindings, for production and dev                                                              |
| `tests/unit/`        | Every route against an in-memory bucket and KV namespace                                                   |
| `tests/integration/` | The Worker in the Workers runtime beside the built site                                                    |
| `tests/e2e/`         | The client pages in a browser against that Worker, at desktop and phone size, and the nightly check of dev |

Links are signed and galleries described in [`packages/media-contract`](../../packages/media-contract/README.md), which the gallery tool shares.
