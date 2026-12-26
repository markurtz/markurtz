<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/api

The client Worker: it checks every client and share link on every request and serves client galleries from the private bucket. How galleries are made and links minted is in [DEVELOPING.md](../../DEVELOPING.md#client-galleries).

## Tasks

```bash
mise run serve --block api   # the Worker on this machine, with the dev bindings and no real data
```

Locally it signs with the Site manager's local secret, which is no real one, and its bucket and KV namespace under `.wrangler/` start empty: a link opens nothing here until a gallery is put there by hand. To see a gallery as its client does, use the Site manager's preview, which runs this Worker over the gallery's own files. The site's Worker doesn't run beside it, so a share page (`/s/<token>`) can't open here; `tests/integration` runs the two together.

```bash
mise run test --block api    # every route in memory
mise run build --block api   # the bundle a deploy would send, in apps/api/dist
```

`format`, `lint`, `scan`, `setup` and `clean` do what they do everywhere; run them from this folder, or from the root with `--block api`. Nothing here deploys: `wrangler deploy` runs in the workflows. The Worker's tests with the site, in the Workers runtime and in a browser, are the joined tests in [`tests/`](../../tests/README.md): `mise run test --block tests`.

## Files

| File              | What it holds                                                                                                                              |
| :---------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`    | The routes: opening a link, its photos, films (by byte range) and zip, making, listing and deleting shares, and the share page             |
| `src/files.ts`    | The files a photo's address sends: each size, download and film copy, what a browser may keep, and a film in pieces                        |
| `src/links.ts`    | The client links, revoked links and shares in KV, and the limit on new shares                                                              |
| `src/page.ts`     | The share page: the site's own page with the gallery's preview written into its head                                                       |
| `src/range.ts`    | A film request's byte range, read as RFC 9110 says                                                                                         |
| `src/worker.d.ts` | The Worker as code outside the Workers runtime sees it: its handler and the parts of each binding it calls, for the Site manager's preview |
| `wrangler.jsonc`  | The Worker's bindings, for production and dev                                                                                              |
| `tests/unit/`     | Every route against an in-memory bucket and KV namespace                                                                                   |
| `.mise/`          | Its tasks: the shared TypeScript ones in `config.toml`, and `build` and `serve` in `tasks/`                                                |

Links are signed and galleries described in [`packages/media-contract`](../../packages/media-contract/README.md), which the gallery tool shares.
