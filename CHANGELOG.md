<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Changelog

All notable changes to markurtz are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> [!NOTE]
> Released sections are never edited. `[Unreleased]` may be written by hand, in any grouping. The release pull request (`release.yml`) moves it into `## [X.Y.Z] - YYYY-MM-DD`; when it is empty, the release writes the section from the [Conventional Commit](https://www.conventionalcommits.org/) subjects since the last tag, under Added (`feat`), Changed (`perf`, `refactor`, `revert`) and Fixed (`fix`), with breaking changes marked **Breaking:**. See [DEVELOPING.md](DEVELOPING.md#releasing).

## [Unreleased]

## [0.3.0] - 2026-12-14

### Added

- add missing Neural Magic posts, talks and model releases (#66)
- my real recipes, linked to each other (#65)
- add site search and a photo tag filter on Studio (#57)
- approved 0.3.0 words for unfinished things, About, Blog, Privacy and Colophon (#59)
- "From my toolkit" cards that open Toolkit at the gear a page used (#58)
- Lab: projects, recipes with cooking aids and cook mode, and experiments (#51)
- bring the TensorFlow post over from Medium (#50)
- Explainers and Notes lists, first-ran notes and post placeholder art (#46)
- Studio's map, a page for each place, and album maps (#43)
- light card art in light mode, as the page tops draw it (#44)
- Software cards as rows with one-ink logo tiles, and project logos drawn on Home (#40)
- Studio: priority timeline, Your galleries, photos with their own addresses, client page under Studio (#39)
- page polish: two-group menu, Toolkit, project logos, Blog lists and quieter filters (#36)
- upload Lab, recipe and post photos, with camera details and places, and no locations (#30)

### Fixed

- accept pruned photo numbers in projects and recipes, and keep Toolkit's focus in Firefox (#64)
- drop aria-hidden from the blurred photo preview (#63)
- give a workflow's firewall start 2 minutes, then one more try (#49)
- check the client page where the deployed build puts it (#42)
- let a test's photo downloads finish before the test ends (#38)
- upload code scanning results only from jobs that pull requests run too (#35)
- give the media tool's photo sync tests time on a slow runner (#34)
- show how a photo was taken, and tighten the site checks (#32)

## [0.2.1] - 2026-12-13

### Changed

- give every project its own .mise and tests (#27)
- move the site to apps/web, each project building to its own dist/ (#24)

### Fixed

- close the issues the bots opened after #27 (#29)
- close the post-0.2.0 CI/CD gaps and remove the AI comment (#22)

## [0.2.0] - 2026-12-12

### Added

- put dev on dev.markurtz.com, and name Cloudflare as the site's host (#18)
- markurtz.com 0.2.0, private client galleries on Cloudflare (#13)

### Fixed

- pass secrets to the Workers deploy, and bind the client Worker's KV namespaces (#17)

## [0.1.0] - 2026-12-11

The first release of [markurtz.com](https://markurtz.com/): my professional work, writing, workshop projects and photography in one place, with the same facts kept on my GitHub profile.

### site

#### Added

- Home, About, Professional (Software, Research and Speaking), Workshop (Builds, Designs and Code, with a page per project), Studio (an album page and a page per photo or film), Blog, Toolkit, Colophon, Accessibility and Privacy pages, plus a 404 page and an expired-link page.
- Hand-drawn page art that plays once as each page opens, and on cards when you hover or focus them. With reduced motion it shows the finished drawing.
- Light and dark themes that follow your system, with a button to switch.
- Search and filters on every list page, kept in the address so a filtered view can be shared.
- A photo viewer with keyboard and swipe navigation, a share and credit menu on every photo and film, and an embed page for each one.
- Feeds for the blog (RSS, Atom and JSON Feed), a sitemap, `robots.txt`, `llms.txt`, `security.txt`, a web app manifest and a link preview image for every page.
- Page counts from Cloudflare Web Analytics, with no cookies and on the live site only.
- Every page reads and works without JavaScript, and every page is checked for accessibility (WCAG 2.2 AA) in both themes.

### content

#### Added

- Every word on the site lives in `content/`: one Markdown file per page, and one YAML file per talk, paper, project, role, post or album. `content/README.md` lists each folder and its fields, and the build stops on a field it doesn't expect.
- Counts on the site come from the stored items, and GitHub stars and Scholar citations refresh on each deploy.

### media

#### Added

- Photos and films live in Cloudflare R2 at `media.markurtz.com`, never in the repository.
- `mise run web:setup --media <folder>` checks each photo's camera, time and place, repairs what it can into a sidecar, sizes it at four widths, uploads it and records it in `content/media.yaml`. Reruns upload only what changed.
- Photo tags (subject, people and theme) are read from Lightroom keywords and checked against `content/labels.yaml`. The site doesn't show them yet.
- A blurred preview shows behind each photo while it loads.
- The first real photo, Antarctica 1. The other albums show placeholders until their photos are uploaded.

### tooling

#### Added

- Every command is one of nine mise verbs: `setup`, `format`, `clean`, `lint`, `test`, `scan`, `build`, `serve` and `check`. DEVELOPING.md lists them.
- Unit, integration and browser tests at five levels, from a smoke check on each commit to a weekly run in three browsers with accessibility checks. Unit tests cover every line.
- One set of design tokens in `design/tokens.json`, from which every color on the site comes.
- An icon library in `packages/icons`.
- An optional pre-commit hook (`mise run setup --hooks`) and a dev container.

### ci

#### Added

- Pull requests get a quality, test and build pipeline, with the built site as a download. Pushes to `main` deploy it at `/dev/`, and a nightly and a Sunday run go deeper.
- `release.yml` keeps a release pull request current. Merging it tags the release, publishes these notes and deploys the site at the root.
- Security and dependency scans, Renovate updates held for 7 days, and the repository's GitHub settings kept in `.github/settings.toml`.

### licensing

#### Added

- The code is open source under the Apache License 2.0. My public photos and films are CC BY-NC 4.0, and my writing, art and brand are all rights reserved. Every file is marked, and `reuse` checks it.
- A "Request permission" type on the issue form, for anyone who wants to use something that isn't open.

[Unreleased]: https://github.com/markurtz/markurtz/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/markurtz/markurtz/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/markurtz/markurtz/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/markurtz/markurtz/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/markurtz/markurtz/releases/tag/v0.1.0
