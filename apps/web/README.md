<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/web

The site at markurtz.com: an Astro static site built from the words and data in [`src/content/`](src/content/README.md). How to work on it is in [DEVELOPING.md](../../DEVELOPING.md).

## Tasks

```bash
mise run serve --block web   # the dev server on this machine
mise run test --block web    # unit and in-browser tests, the built site with no browser, then Playwright and Lighthouse
mise run build --block web   # the site, in apps/web/dist; WEB_PREVIEW=1 for a preview kept out of search
```

`format`, `lint`, `scan`, `setup` and `clean` do what they do everywhere; run them from this folder, or from the root with `--block web`. Nothing here deploys: the workflows do.

## Files

| File                 | What it holds                                                                         |
| :------------------- | :------------------------------------------------------------------------------------ |
| `src/`               | The pages, layouts, components, scripts and styles                                    |
| `src/content/`       | The site's words and data, one YAML file per collection or entry                      |
| `public/`            | Files served as they are                                                              |
| `astro.config.mjs`   | The build: the base path, the integrations and the output in `dist/`                  |
| `wrangler.jsonc`     | The site's Workers on Cloudflare: `dist/` as static files, with no code               |
| `lighthouserc.json`  | The Lighthouse budgets for the browser tests                                          |
| `tests/unit/`        | One test file per source file, in jsdom, and `*.browser.test.ts` files in Chromium    |
| `tests/integration/` | The built site read with no browser                                                   |
| `tests/e2e/`         | Every sitemap page in a browser, in light and dark with axe, and the site's behaviors |
| `.mise/`             | Its tasks; `lib/` holds the color and dead-style checks that lint and build run       |

The tests and their tiers are described in [tests/README.md](../../tests/README.md). The libraries the site imports are in [`packages/`](../../packages/).
