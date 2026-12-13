<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Developing `markurtz`

This guide is for working on the site itself: setting up a checkout, the commands you run every day, how the tasks are laid out, and how tests, publishing and releases work. It is a personal site, so pull requests from outside aren't accepted; [issues](https://github.com/markurtz/markurtz/issues/new/choose) are welcome.

## Prerequisites

Every tool is pinned and installed by [mise](https://mise.jdx.dev), so a laptop, the dev container and CI run the same versions through the same commands. You install only [Git](https://git-scm.com/) and mise ([installation guide](https://mise.jdx.dev/getting-started.html), then [activate it in your shell](https://mise.jdx.dev/getting-started.html#activate-mise)). The tools are locked for Linux (x64 and arm64) and macOS on Apple silicon.

## Setup

```bash
git clone https://github.com/markurtz/markurtz.git
cd markurtz
mise trust              # allow this repository's .mise/config.toml
mise run setup --hooks  # install the pinned tools, the packages and the commit hook; never prompts
mise run check          # the quick check: it should pass on a fresh clone
mise run serve          # the site at http://localhost:4321/ with live reload
```

Run `setup --hooks` once after cloning; afterwards plain `mise run setup` keeps the tools and packages current and leaves the hook alone. The dev container installs mise and runs `mise run setup` for you.

A new repository on GitHub needs two more steps, once:

1. `mise run setup --settings` applies `.github/settings.toml` (merge rules, rulesets, environments, Pages and labels). It needs an admin: `gh auth login`, or `GH_TOKEN`.
2. Install [Renovate](https://github.com/apps/renovate) and choose **All repositories**. This is the one step no command can do; `setup --settings` and `scan --settings` say so until Renovate's dashboard issue or onboarding pull request appears.

## Verbs

Every command is a mise task. Nine verbs cover everything, in three groups:

| Group     | Command           | What it does                                                                                                                                                                                                                                                                                                                                                                                              |
| :-------- | :---------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace | `mise run setup`  | Installs the tools and the packages, and never touches the commit hook. `--hooks` also installs the hook; `--lock` only rewrites `mise.lock` and `pnpm-lock.yaml`; `--settings` only applies `.github/settings.toml` to GitHub                                                                                                                                                                            |
| Workspace | `mise run format` | Rewrites files into their format, and writes the generated files: the brand tokens in `packages/tokens/src/` from its `tokens.json`, the README's site blocks and `apps/web/src/content/README.md` from `apps/web/src/content/`, the file tables in `.config/README.md` and `.github/WORKFLOWS.md`, and the VS Code settings in `.devcontainer/devcontainer.json` from `.vscode/`. `--check` only reports |
| Workspace | `mise run clean`  | Removes build output and tool caches; `--all` also removes `node_modules`. Never a tracked file or `.env`                                                                                                                                                                                                                                                                                                 |
| Verify    | `mise run lint`   | Static checks, the site's type check included                                                                                                                                                                                                                                                                                                                                                             |
| Verify    | `mise run test`   | Tests by type and level: every type at sanity by default (see [Testing](#testing))                                                                                                                                                                                                                                                                                                                        |
| Verify    | `mise run scan`   | Secret, tool, dependency, workflow and license scans; `--sarif-dir <dir>` writes SARIF reports. `--settings` only lists what differs between GitHub and `.github/settings.toml`, and whether Renovate is installed                                                                                                                                                                                        |
| Build     | `mise run build`  | Builds the site into `apps/web/dist/` for `/`; `--target dev` builds for `/dev/` and `--target pr-<n>` for `/pr-<n>/`                                                                                                                                                                                                                                                                                     |
| Build     | `mise run serve`  | Runs the site's dev server with live reload                                                                                                                                                                                                                                                                                                                                                               |
| Build     | `mise run check`  | The quick check: `format --check`, `lint` and `test --unit --smoke`. The commit hook runs `check --changed`                                                                                                                                                                                                                                                                                               |

File paths limit `format`, `lint` and `check`, such as `mise run format README.md`. `--changed` limits them to the tracked files that differ from `HEAD`, and `test` to the tests related to them. `--block <name>` (repeatable) runs one block's part of any verb, down its tiers, such as `mise run lint --block web`; CI runs each block this way. Every block task takes its verb's whole flag set and ignores the flags that mean nothing to it.

## How the tasks are laid out

The tasks run in three tiers. A root verb runs the same-named task of `repo` and of every project, each in its own folder; such a task runs its own tools and calls the node tasks its files need, passing its paths. Every project keeps its tools and tasks in a `.mise/` of its own beside its code.

| Block      | Kind                 | What it holds                                                                                                                                              | Tasks                                                                                        |
| :--------- | :------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| `repo`     | The root's own block | Every file no project owns: the top-level Markdown, the workflows, `.config/` and `.mise/`, with their tests in `.github/tests/` and `.mise/tests/`         | `setup`, `format`, `clean`, `lint`, `test`, `scan`                                           |
| `web`      | App                  | The Astro site in `apps/web/` (`src/`, `src/content/`, `tests/`)                                                                                           | `setup`, `format`, `clean`, `lint`, `test`, `build`, `serve`, `scan`                         |
| `api`      | App                  | The client Worker in `apps/api/` ([its README](apps/api/README.md))                                                                                        | `setup`, `format`, `clean`, `lint`, `test`, `build`, `serve`, `scan`                         |
| `tests`    | Joined tests         | The tests that need the site and the Worker together, in `tests/` ([Testing Guide](tests/README.md))                                                       | `setup`, `format`, `clean`, `lint`, `test`, `scan`                                           |
| `infra`    | App                  | The Cloudflare account as OpenTofu files in `infra/` ([Infrastructure](#infrastructure))                                                                   | `setup`, `format`, `clean`, `lint`, `test`, `build`, `scan`, and its own `plan` and `apply`  |
| `media`    | Tool                 | The photo, film and client gallery tools in `tools/media/` ([its README](tools/media/README.md)), run only on Mark's machine                               | `setup`, `format`, `clean`, `lint`, `test`, `scan`, and its own `studio` and `gallery`       |
| `packages` | Libraries            | [icons](packages/icons/README.md), [tokens](packages/tokens/README.md), [media-contract](packages/media-contract/README.md) and `testing`, one job in CI | `setup`, `format`, `clean`, `lint`, `test`, `scan`, in each package                          |
| `node`     | Toolchain, hidden    | pnpm, oxfmt (every JSON, script, style and Astro file), oxlint and the runtime license allowlist                                                           | `setup`, `format`, `clean`, `lint`, `scan`                                                   |

Run one block with `--block`, such as `mise run lint --block web` or `mise run test --block packages`, or `cd` into a project and run the verb there. A project's own task has its folder in its name: `mise run //infra:plan`, `mise run //tools/media:studio`. A node task runs over some paths, such as `mise run //:node:format apps/web/src/`. `mise tasks ls --all` lists every task, and `--hidden` adds the node tasks.

Key locations:

- `.mise/config.toml`: settings, `[env]`, the nine verbs, which only forward their flags and paths, and the shared TypeScript tasks (`ts:<verb>`) every TypeScript project extends.
- `<project>/.mise/config.toml`: a project's tools and tasks, such as `apps/web/.mise/config.toml`; its scripts are in `tasks/` and their helpers in `lib/` beside it.
- `.mise/tasks/repo/` and `.mise/tasks/node/`: the repo's own tasks and the node tasks, one file each. The node tasks set `#MISE hide=true`.
- `.mise/lib/` holds what every project's tasks share: `task.sh` (`step` runs and labels one check, `select_files` picks the files a task works on), `verb.sh` (the root verbs) and the TypeScript tasks' scripts in `ts/`. For `repo:format`, `packages/tokens/src/generate.ts` writes the brand tokens, `.mise/tasks/repo/lib/readme.ts` the README's site blocks and, through `content-guide.ts`, `apps/web/src/content/README.md`, `readmes.ts` the folder READMEs' file tables, and `devcontainer.ts` the dev container's VS Code settings.
- `.mise/tasks/repo/lib/settings.ts` checks `.github/settings.toml` in `repo:lint`, compares it with GitHub in `scan --settings` and applies it in `setup --settings`.
- `.mise/conf.d/`: the root's tool pins (`repo.toml`, `node.toml`); `mise.lock` pins every project's.
- `.config/`: each tool's configuration.

Each folder has a short README: [.config](.config/README.md) (which tool reads which file), [.mise](.mise/README.md) (the layout and how to add a tool, task or helper), [.github](.github/WORKFLOWS.md) (the workflows, actions and settings; named WORKFLOWS.md, because GitHub would show a README there in place of the repository's own) and [.devcontainer](.devcontainer/README.md).

## Where code goes

| Folder         | What goes there                                                                                                                                                 |
| :------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/`        | Everything that is deployed, one folder each: the site in `apps/web/`, with its words and data in `apps/web/src/content/`, and the client Worker in `apps/api/` |
| `packages/`    | Code that two or more of the others import. It never runs by itself                                                                                             |
| `tools/`       | Full packages that are run but never deployed or imported. A tool imports only from `packages/`                                                                 |
| `infra/`       | The Cloudflare account                                                                                                                                          |
| `tests/`       | The tests that need two projects at once: the client Worker with the site's build                                                                              |

Each app, package and tool keeps its own `package.json`, README, `.mise/`, `src/` and `tests/`. Only code that two of them share becomes a package. The lint checks these rules (`apps/web/tests/unit/source/` and `.mise/tests/unit/rules/`).

## Environment

mise loads a local `.env` (ignored by git) if you keep one. `studio`, `gallery` and the infra tasks read their own variables from it (see [Photos and films](#photos-and-films)). These variables change a run:

| Variable                                                                     | What it does                                                                                                                                                                                                                                       |
| :--------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SECURITY_OFFLINE`                                                           | 1 makes `scan` skip `mise audit` and osv-scanner and run zizmor offline.                                                                                                                                                                           |
| `GH_TOKEN`                                                                   | Lets zizmor run its online audits (read-only is enough).                                                                                                                                                                                           |
| `SITE_URL`                                                                   | The site's public address with a trailing slash, for canonical links, feeds, previews and the sitemap.                                                                                                                                             |
| `PUBLIC_MEDIA_BASE`                                                          | Where photos and films are served from, with a trailing slash. Unset, every build loads them from `https://media.markurtz.com/` (`siteConfig.media`), so local and test builds show the real photos.                                               |
| `PUBLIC_CF_ANALYTICS_TOKEN`                                                  | The Cloudflare Web Analytics token. The beacon loads only in a production build for the site root, never in `serve`, `/dev/` or a pull request's preview.                                                                                          |
| `FETCH_METRICS`                                                              | 1 fetches GitHub stars and Google Scholar citations during the build; otherwise, or when a fetch fails, the numbers stored in `apps/web/src/site.config.ts` are used. CI's firewall blocks Scholar, so the deploy keeps the stored citation count. |
| `GITHUB_TOKEN`                                                               | Optional, for `FETCH_METRICS`: raises GitHub's API rate limit.                                                                                                                                                                                     |
| `MEDIA_DRIVER`, `R2_*`                                                       | Where `media:studio` uploads: see [Photos and films](#photos-and-films).                                                                                                                                                                           |
| `CLIENT_SIGNING_SECRET`, `CLIENT_SIGNING_SECRET_DEV`, `R2_CLIENT_BUCKET_DEV` | What `media:gallery` signs links with and uploads to: see [Client galleries](#client-galleries).                                                                                                                                                   |
| `CLOUDFLARE_*`, `TOFU_STATE_*`                                               | What `//infra:plan` and `//infra:apply` read: see [Infrastructure](#infrastructure).                                                                                                                                                                   |
| `WEB_PREVIEW_PORT`, `WEB_DEV_PORT` | The ports the site's browser tests serve the build on (4173) and start the dev server on for the one test that opens it (4322), so two runs on one machine can keep apart. |

`ASTRO_TELEMETRY_DISABLED` is always on, so the Astro CLI sends no usage data of its own while it builds.

## Infrastructure

Every Cloudflare resource the site uses is defined in `infra/` and changed with [OpenTofu](https://opentofu.org/). OpenTofu owns the lasting resources: zones, DNS records, redirect rules, buckets, KV namespaces, Worker domains and routes. Worker code and the site's files are deployed with wrangler, so a deploy never touches DNS and a DNS change never redeploys the site. The state is one file in the private R2 bucket `markurtz-tofu-state`.

| What OpenTofu owns        | Which                                                                                              |
| :------------------------ | :------------------------------------------------------------------------------------------------- |
| Zones                     | markurtz.com, markjkurtz.com and markkurtzjr.com                                                   |
| DNS records               | Every record in the three zones, but the ones Cloudflare makes for a bucket's or a Worker's domain |
| Redirects                 | markjkurtz.com and markkurtzjr.com to markurtz.com                                                 |
| Buckets                   | `markurtz-media`, `markurtz-clients`, `markurtz-clients-dev` and `markurtz-tofu-state`             |
| KV namespaces             | The client Worker's links, for production and dev                                                  |
| Worker domains and routes | The site's domains and the client Worker's routes, once switched on                                |

One thing is managed in the dashboard: the media bucket's domain, media.markurtz.com ([Set up the bucket](#set-up-the-bucket-once)).

| Task                   | What it does                                                                                                                                                         | Needs                                                               |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------ |
| `mise run lint --block infra`  | Validates the files. Part of `mise run lint`                                                                                                                         | Nothing                                                             |
| `mise run test --block infra`  | `--unit` checks the files with a fake provider, `--int` makes a read-only plan and fails on a change nobody expects, and `--e2e` checks what the live domains answer | Nothing for `--unit` and `--e2e`; `infra:plan`'s tokens for `--int` |
| `mise run //infra:plan`  | Shows what would change in the account and saves the plan to `infra/dist/tfplan`. `--drift` exits 2 when anything would                                              | The read-only token and the state token                             |
| `mise run //infra:apply` | Applies `infra/dist/tfplan`, exactly as the plan showed it. OpenTofu refuses a saved plan once the state has moved on                                                | The write token and the state token                                 |

Resources that hold data (the zones and the buckets) are marked so OpenTofu refuses to destroy them. A resource that already exists in the account gets an `import` block in `infra/imports.tf`, and its first plan must show it as an import with nothing to add, change or destroy.

Every merge to `main` plans the account against `main`'s `infra/` and applies the plan when it has anything to apply (`plan-check.ts --changes`), so a change whose own merge failed CI goes out with the next merge that passes.

### Set up the state and tokens (once)

1. **Create the state bucket.** In R2, create a bucket named `markurtz-tofu-state` (Standard storage, automatic location) with no public address. `infra/storage.tf` imports it on the first apply.

2. **Make a token for the state bucket.** In R2, Manage API tokens, create an API token with **Object Read & Write** on **`markurtz-tofu-state` only**. Copy its Access Key ID and Secret Access Key.

3. **Make three Cloudflare API tokens**, each under My Profile, API Tokens, Create Custom Token, and none of them account-wide:
   - _Plan_ (read-only): Account, Workers R2 Storage, Read; Account, Workers KV Storage, Read; Account, Workers Scripts, Read; Account, Account Analytics, Read; Zone, Zone, Read; Zone, DNS, Read; Zone, Single Redirect, Read; Zone, Workers Routes, Read. Zone resources: the three zones.
   - _Apply_: the same permissions with Edit in place of Read (the API names some of them Write, such as DNS Write).
   - _Deploy_: Account, Workers Scripts, Edit, and nothing else. Only wrangler uses it.

4. **Put them in your `.env`** to plan from your machine:

   ```bash
   CLOUDFLARE_ACCOUNT_ID=<account id>
   CLOUDFLARE_API_TOKEN=<the plan token>
   TOFU_STATE_ACCESS_KEY_ID=<state access key id>
   TOFU_STATE_SECRET_ACCESS_KEY=<state secret access key>
   ```

   The apply and deploy tokens go only to GitHub ([.github/SECRETS.md](.github/SECRETS.md)).

### Switch on domains and routes

A Worker's domain or routes can only be made once wrangler has deployed it, so `infra/settings.auto.tfvars` switches each environment on separately:

1. **Dev's site.** Deploy main once (`WEB_PREVIEW=1 SITE_URL=https://dev.markurtz.com/ mise run build --block web`, then `pnpm --dir apps/api exec wrangler deploy --config ../web/wrangler.jsonc --env dev`), add `"dev"` to `enable_site_domains`, and plan and apply. dev.markurtz.com then serves main, never indexed or counted.
2. **The client Worker**, per environment: deploy it (`pnpm --dir apps/api exec wrangler deploy --env dev`, or `--env ""` for production), set its secret, and add the environment to `enable_client_routes`.
3. **Production's site** is on, since the cut-over from GitHub Pages ([Moving the domain from GitHub Pages](#moving-the-domain-from-github-pages)).

## Client galleries

A client gets one link, `https://markurtz.com/studio/clients/#<token>`, that opens their gallery with the rights Mark gave it. From there they can share any photos, or the whole gallery, with links of their own. The client Worker in `apps/api/` checks every link on every request and serves the photos from the private bucket `markurtz-clients`; nothing about a client is ever in this repo. Galleries are run from your machine with `mise run //tools/media:gallery`, which refuses to run in CI.

### Set up (once)

1. **Make the dev bucket and widen the token.** Create `markurtz-clients-dev` like `markurtz-clients` ([Set up the bucket](#set-up-the-bucket-once)), and add it to the R2 token's buckets. `infra/clients.tf` imports or creates both.

2. **Make a signing secret per environment**, at least 32 characters, such as `openssl rand -base64 48`. Give each to its Worker, then keep a copy in your `.env`, which mints links with it:

   ```bash
   env -u CLOUDFLARE_API_TOKEN pnpm --dir apps/api exec wrangler secret put SIGNING_SECRET --env ""
   env -u CLOUDFLARE_API_TOKEN pnpm --dir apps/api exec wrangler secret put SIGNING_SECRET --env dev
   ```

   `env -u` drops the read-only plan token your `.env` gives a shell where mise is active: wrangler would use it over your `wrangler login` and refuse the write. The gallery tool drops it the same way.

   ```bash
   CLIENT_SIGNING_SECRET=<production secret>
   CLIENT_SIGNING_SECRET_DEV=<dev secret>
   R2_CLIENT_BUCKET_DEV=markurtz-clients-dev
   ```

3. **Log wrangler in** with `pnpm --dir apps/api exec wrangler login`: listing and revoking links read and write the Worker's KV namespace through it.

### Deliver a gallery

Put the photos in a folder with a `gallery.yaml` beside them (git ignores the name everywhere):

```yaml
title: Alex and Sam
place: Lakeside Inn
date: 2026-06-14
cover: DSC_0412.jpg # optional; the first photo otherwise
parts: # the timeline's headings, each from its first photo
  - title: Getting ready
    from: DSC_0001.jpg
    where: Suite # optional tags for the whole part
  - title: Ceremony
    from: DSC_0100.jpg
    where: Garden
photos: # optional: a range or one photo overrides its part
  DSC_0100.jpg..DSC_0160.jpg: { kind: Candid }
  DSC_0142.jpg: { who: [Alex, Sam], kind: Portrait }
```

Tags (`who`, `where`, `kind`) are never required: a gallery with none works, and a facet with no tags is left out of the Filter menu. Then:

```bash
mise run //tools/media:gallery --make ~/Pictures/smith-wedding     # upload; run again to add a delivery
mise run //tools/media:gallery --mint smith-wedding --download     # print the client link
```

Running `--make` again on the same folder with more photos adds them as a new dated delivery; photos already there keep theirs. A photo taken out of the folder leaves the gallery, with its files. A photo edited under the same name isn't sent again: give it a new name. Photos are JPEG, TIFF or PNG; export HEIC first. A part whose first photo isn't there yet waits for the delivery that has it. The gallery's id is the folder's name unless `gallery.yaml` sets `id`.

| Command              | What it does                                                                                                                                                        |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--make <folder>`    | Sizes every new photo (grid, viewer and a small preview crop), uploads them with the originals, zips the whole gallery for "Download all" and writes `gallery.json` |
| `--mint <gallery>`   | Prints a new client link. `--download` lets it download originals and the zip; `--expires <days>` ends it                                                           |
| `--links <gallery>`  | Every client link minted for it, live or not, and the shares each has made                                                                                          |
| `--revoke <id>`      | Turns a client or share link off for good, within a minute. Revoking a client link ends its shares too                                                              |
| `--remove <gallery>` | Deletes its files and revokes its links, after asking (`--yes` skips the question)                                                                                  |

Add `--dev` to any of them to work on the dev bucket and secret, for sample galleries only.

A zip over 4.9 GB is too big for one upload, so a gallery that large has no zip, and "Download all" downloads photo by photo.

### Check the whole flow on dev

Before a release, `MEDIA_E2E=1 mise run test --block media --e2e` makes a sample gallery on the dev bucket, opens its link on dev.markurtz.com, revokes the link, waits for the Worker to refuse it, then removes the gallery. It needs the dev keys in your `.env` and the dev client Worker switched on, and it never runs in CI.

### Limits

Workers KV's free plan allows 1,000 writes a day across the whole account, counted to midnight UTC. Making or deleting a share is one write each, and so is minting or revoking a link. One client link can make or delete about 30 shares an hour; after that the page says to try again later. If the day's writes run out, galleries still open, but no link can be made, deleted or revoked until midnight UTC. The namespaces are in `infra/clients.tf`.

### Rotate the signing secret

If a secret might have leaked, every link signed with it can be forged. Set a new one with `wrangler secret put` and in your `.env`, then mint each live gallery's client links again (`--links` lists them) and send them out. Old links, and the shares made from them, stop at once.

## Photos and films

Photos and films live in a Cloudflare R2 bucket, served at `media.markurtz.com`. The originals stay on your machine. `mise run //tools/media:studio <folder>` checks each photo's metadata, sizes it, uploads it and writes its entry in `apps/web/src/content/media.yaml`; you commit that file.

### Set up the bucket (once)

1. **Create the bucket.** In the Cloudflare dashboard, open R2 and create a bucket named `markurtz-media` (Standard storage, automatic location). Leave its `r2.dev` public address turned off.

2. **Connect the domain.** In the bucket's Settings, under Custom Domains, connect `media.markurtz.com`. This needs markurtz.com's DNS on Cloudflare. Wait until the domain shows Active.

3. **Make a token for your two buckets only.** Create a second bucket, `markurtz-clients`, the same way but with no public address or domain: it stays private, for 0.2's client galleries. Then in R2, open Manage API tokens and create an API token with **Object Read & Write**, applied to **`markurtz-media` and `markurtz-clients` only**. Copy the Access Key ID and the Secret Access Key (the secret is shown once), and the Account ID from the R2 overview.

4. **Put the token in your `.env`, and nowhere else.** It never goes in GitHub or CI: uploads only run on your machine, and the helper refuses to upload when `CI` is set.

   ```bash
   MEDIA_DRIVER=r2
   R2_ACCOUNT_ID=<account id>
   R2_BUCKET=markurtz-media
   R2_ACCESS_KEY_ID=<access key id>
   R2_SECRET_ACCESS_KEY=<secret access key>
   PUBLIC_MEDIA_BASE=https://media.markurtz.com/
   R2_CLIENT_BUCKET=markurtz-clients
   ```

5. **Set the repository variable.** Once `https://media.markurtz.com/` answers, add a repository **variable** (not a secret) named `MEDIA_BASE` with that address, under Settings, Secrets and variables, Actions, Variables. The deploy passes it to the build as `PUBLIC_MEDIA_BASE`.

### Add or update an album

```bash
mise run //tools/media:studio ~/Pictures/antarctica
mise run //tools/media:studio ~/Pictures/"Petermann Island" --album antarctica
```

Point the helper at a folder of photos (and at most one `.mp4` film) for one Studio album. The album is the folder's name when that is an album's slug (`apps/web/src/content/studio/<slug>.yaml`); otherwise name it with `--album`. Run it again whenever the folder changes: it keeps the album in step with the folder and never repeats an upload.

The same helper takes photos for a Lab project, a recipe or a post, named instead of an album:

```bash
mise run //tools/media:studio ~/Pictures/desk --project coffee-table      # lab/projects/coffee-table/01, …
mise run //tools/media:studio ~/Pictures/chili --recipe chili             # lab/recipes/chili/01, …
mise run //tools/media:studio ~/Pictures/post --post 2026-12-my-post      # blog/2026-12-my-post/01, …
```

| Option      | Its file                                        | Where the photos' keys go                                                                   |
| ----------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `--project` | `apps/web/src/content/projects/<slug>.md`       | In its facts, the YAML between the leading `---` lines: the first fills the cover placeholder in `img` (or becomes `img` when it has none), the rest are appended to its `photos` list. The write-up below is left as it is. |
| `--recipe`  | `apps/web/src/content/recipes/<slug>.cook`      | In its facts, the YAML between the leading `---` lines: the first fills its `image` (its placeholder, or when it has none yet); any others are printed, since a recipe has one picture. The Cooklang steps below are left as they are. |
| `--post`    | `apps/web/src/content/posts/<slug>` (or `.yaml`) | Printed, for the post's text to use; the post's file is left alone.                         |

These photos are taken at home, so a missing lens or location doesn't stop the run, no place is looked up, and a film or `--keep-gps` is refused.

Each entry in `apps/web/src/content/media.yaml` records the file it came from (`source: { name, sha256 }`), so the helper matches each file in the folder by name:

| The file                                       | What happens                                                                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Same name, same hash                           | Skipped. A size missing from the bucket is uploaded again, so a run that stopped halfway heals on the next one.                                                    |
| Same name, new hash (re-edited or re-exported) | Replaced: a new version is uploaded and the entry is updated. Alt text and captions stay. The old version's files are retired, not deleted (see below).            |
| New name                                       | Added, into the album's first placeholder, else under the next number nobody has used, and appended to the album's `photos` list (reorder it by hand if you like). |
| In `media.yaml` but gone from the folder       | Listed and left alone. `--prune` removes its entry, retires its files, and adds its number to the album's `retired` list so no later photo gets it.                |

Before changing anything it prints that plan and asks (`--yes` skips the question). Then, for each photo it adds or replaces:

1. Checks the camera, lens, capture time, time zone offset and location (for a project, recipe or post, only the camera and time).
2. Repairs what it reasonably can, writing each repair to a sidecar `<name>.xmp` beside the original (the original is never changed): `--shift -05:00` first corrects a camera left on home time, `--track walk.gpx` geotags from your phone's GPS track, a photo between two close neighbors (30 minutes and 2 km, or `--near-minutes` and `--near-km`) gets their midpoint, a missing time in a numbered sequence falls between its neighbors, and the offset comes from the place and date. A sidecar you write yourself counts too.
3. Finds each album photo's place (see [Places](#places)), lists every repair, gap and place, and stops on a gap unless you pass `--allow-missing`.
4. Makes WebP at 480, 960, 1600 and 2400 px wide (never wider than the original), keeping the camera, lens, settings and time in every size, and never the location: a public file gives no exact spot away. In an album, `--keep-gps IMG_0042.jpg` (once per photo) keeps it for a photo where the exact spot is the point; its entry says `exactLocation: true`, and deleting that line and running again takes the location back out. A film loses its location the same way.
5. For a new photo, gives it its alt text, asked for every new photo before the first upload (or read from a YAML map of file name to alt text with `--alt-file`), the credit "Mark Kurtz" and the license CC BY-NC 4.0.
6. Makes its blurred preview: a 16-pixel-wide WebP of under 600 bytes, stored in its entry as `preview`. Pages show it behind the photo while the photo loads, and the photo fades in over it.
7. Records how it was taken in its entry: `taken`, `camera`, `lens` and `exposure` (focal length in mm, f-number, shutter and ISO), as the photo's page shows them.

Each photo is a folder in the bucket, named by its key: `studio/antarctica/01/1600-3fa9c2e1.webp`. The last part is the version, 8 characters of a hash of the original and the way its files are made, so a replaced photo has a new address and nothing needs a cache purge. When the way changes (as when locations started coming out of every file), the next run makes the folder's photos again under new versions and retires the old files. A film is `studio/<album>/film/video-<version>.mp4`, with a poster `poster-<version>.jpg` made from a still of the same name beside it, or from its first frame if ffmpeg is installed.

The helper saves `media.yaml`, the album, project or recipe file, `apps/web/src/content/media-retired.yaml` and `apps/web/src/content/place-names.yaml` together after each photo, so a run that stops halfway leaves them agreeing. Review them with `git diff` and commit them.

The live site is built from the newest release, which may still name a replaced or pruned photo's old files, so the helper never deletes them. It lists them in `apps/web/src/content/media-retired.yaml` with the day they were retired. After 30 days, `mise run //tools/media:studio --clean` deletes them from the bucket and takes them off the list; it asks first, and keeps any file `media.yaml` names again. It also keeps, and leaves on the list, any file the newest release tag still names, however long ago it was retired, since the live site is built from that tag; run it from a clone with its tags (`git fetch --tags`). A sync run reminds you when files are due. A bucket lifecycle rule can't do this, because R2 counts a rule's days from the upload, not from the replacement.

Every photo that isn't a placeholder needs a preview, and the content check fails without one. A rerun adds a preview to any photo in the folder that lacks one, uploading nothing. To add previews with no folder at hand, run `mise run //tools/media:studio --previews`: it makes each missing one from the photo in `apps/web/src/assets/photos` or the smallest size on the media host, and uploads nothing. Placeholders and YouTube thumbnails get no preview.

Without `MEDIA_DRIVER=r2` the files go to `apps/web/public/media/` instead, for trying it out locally; set `PUBLIC_MEDIA_BASE` to the local server's `media/` address to see them.

The deploy build checks that every real file in `media.yaml` is on the media host, fails if one is missing, and crops each photo's link preview from it. Pull request and local builds never call the media host: their pages still show the real photos, but the link previews use the placeholder.

### Places

Each album photo with a location gets a place, looked up on your machine in exiftool's own list of towns, so no location is sent anywhere:

| How far the nearest town is | The place                                                                                                 |
| --------------------------- | --------------------------------------------------------------------------------------------------------- |
| Up to 50 km                 | The town, such as Ísafjörður, Iceland                                                                     |
| Up to 250 km                | The town's region, such as Westfjords, Iceland                                                            |
| Farther, or at sea          | The album's own place: `--place "The Drake Passage"` for the run, else the album's `area`, else its `place` |

A photo with no location has no place. The album file's `places` list holds each place's name, country and the town's pin (never where a photo was taken), with the keys of the photos taken there; the map and place pages are built from it.

Before uploading, the helper shows every photo's place and asks once for a better name for each town it hasn't seen before (Enter keeps it). Your answers go in `apps/web/src/content/place-names.yaml`, so every later photo from there takes the same name; edit that file to change one. `--yes` asks nothing and keeps the names as found.

### Tag photos in Lightroom

Tags say what a photo shows, who is in it and what it belongs to. In 0.1.0 they're stored in `media.yaml` and checked, and nothing on the site shows them yet.

1. In Lightroom, make three top-level keywords: **Subject**, **People** and **Theme**. File every keyword you use under one of them, such as `Subject > Penguin`, `People > Mark Kurtz` or `Theme > Wildlife`.
2. Add each tag to its list under `media` in `apps/web/src/content/labels.yaml`. Subjects and themes are lower case (`penguin`); people keep their names' capitals (`Mark Kurtz`).
3. Export as usual, with keywords included. The helper reads them from the export's `lr:hierarchicalSubject` and writes them to the photo's `tags`. Synonyms and keywords marked "don't export" are left out.
4. A keyword with no group, under another parent, or missing from its list stops the run before anything is uploaded, and the helper names it. Add it to the list or fix it in Lightroom, then run again.

Names stay in the public files: anyone can read the keywords in a photo on the site. To keep someone private, leave them untagged.

To change tags on photos already uploaded without exporting again, update the keywords on the files in the folder and run the helper with `--tags-only`. It updates `tags` in `media.yaml` and uploads nothing.

## Domain and page counts

Cloudflare Workers serves the site: the newest release at `markurtz.com` and main at `dev.markurtz.com`, each a Worker custom domain that OpenTofu makes (`infra/site.tf`), with its own DNS record and certificate. The client Worker answers `/clients/api/*` and `/s/*` on each host through routes (`infra/clients.tf`). markkurtzjr.com and markjkurtz.com redirect to markurtz.com through Cloudflare Redirect Rules, and so does `www.markurtz.com`. The old `/dev/` folder, where GitHub Pages served main, redirects to the same path on `dev.markurtz.com` (`infra/zones.tf`).

### DNS records

Every record in the three zones is in `infra/zones.tf`, and OpenTofu changes them; don't edit them in the dashboard. The custom domains add their own records for `markurtz.com` and `dev.markurtz.com`, and R2 adds `media` when the bucket's custom domain is connected. `www` is a proxied placeholder, so its redirect rule answers.

### Moving the domain from GitHub Pages

Until 0.2.0, GitHub Pages served `markurtz.com`. The move to Workers went in this order, each step its own merge:

1. **Connect dev:** the client Worker's KV namespace ids in `apps/api/wrangler.jsonc`, and secrets passed on to `workers.yml`, so that merge deployed both dev Workers. Then `dev` in `enable_site_domains` and `enable_client_routes`.
2. **Release:** the release with those ids, deployed to the production Workers, and the site Worker's workers.dev address compared with `markurtz.com`.
3. **Cut over:** `production` in both lists, in the change that removes GitHub's records for `markurtz.com` and the Pages deploy. OpenTofu destroys the records first, since the custom domain can't be made beside them, so the site is unreachable for the minute or so the domain and its certificate take.

To go back, put the records and `deploy.yml`'s Pages jobs back from the history and take `production` out of both lists.

### Page counts

[Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/) counts visits with no cookies, so there is no consent banner. To set it up:

1. In Cloudflare, open Web Analytics, add a site, choose the option for sites not proxied through Cloudflare, and enter `markurtz.com`.
2. Copy the token from the snippet it shows. Leave the snippet itself: the site writes its own beacon tag, which its CSP allows.
3. Add a repository **variable** named `CF_ANALYTICS_TOKEN` with the token. It ships in every page, so it isn't a secret.
4. Set data retention to the shortest it offers.

The deploy passes the token to the build, and only the build for the site root uses it, so `/dev/`, pull request builds and `serve` never count. Without the variable, no beacon loads.

## Quality Checks

- **Formatting:** [rumdl](https://rumdl.dev) for Markdown, [yamlfmt](https://github.com/google/yamlfmt) for YAML, [tombi](https://tombi-toml.github.io/tombi/) for TOML, [shfmt](https://github.com/mvdan/sh) for shell and [oxfmt](https://oxc.rs/docs/guide/usage/formatter) for JSON, JavaScript, TypeScript, CSS and Astro. `format --check` also fails when a generated file (see [Verbs](#verbs)) is out of date.
- **Linting:** rumdl, [yamllint](https://yamllint.readthedocs.io/), tombi, [ShellCheck](https://www.shellcheck.net/), [typos](https://github.com/crate-ci/typos), [jactionlint](https://github.com/jdx/jactionlint), [reuse](https://reuse.software) for licensing, [lychee](https://lychee.cli.rs) for local links, [oxlint](https://oxc.rs/docs/guide/usage/linter) and `astro check`. Besides the tools, `lint` checks:
  - the tool lockfile: every tool and platform has an entry in `.mise/mise.lock`, and there is no `actions.lock` (the workflows pin actions by SHA);
  - the shape of `.github/settings.toml` (`tasks/repo/lib/settings.ts`);
  - the CHANGELOG: `## [Unreleased]` first, then each release newest first;
  - the folder READMEs' file tables: no row may still say `TODO`;
  - colors: every color in the site comes from `packages/tokens/tokens.json`, as a `var()` or `color-mix()` of one in CSS, or the same hex elsewhere (`@markurtz/tokens` has them for scripts).
- **After the build:** `web:build` fails on a class in `apps/web/src/styles` that nothing renders.
- **Scans:** [gitleaks](https://github.com/gitleaks/gitleaks), `mise audit`, [osv-scanner](https://google.github.io/osv-scanner/), [zizmor](https://docs.zizmor.sh/) and the runtime license allowlist. CI also runs [CodeQL](https://codeql.github.com/) and, on pull requests, GitHub's dependency review.

## Testing

`mise run test` takes types (`--unit`, `--int`, `--e2e`; none runs all three) and a level (`--smoke`, `--sanity` by default, `--regression`, `--nightly`, `--weekly`), plus `--changed` and `--cov`. The commit hook runs smoke; pull requests run sanity, `main` regression, the nightly run nightly and Sunday's run weekly. Every browser run is offline. [tests/README.md](tests/README.md) is the testing guide: the tiers, the intent and cadence tags, coverage, the shared setup and the template for a new test.

The workflows have tests of their own, from contract rules to running them in act with Docker: see [Testing workflows](tests/README.md#testing-workflows) and [Dry runs](.github/WORKFLOWS.md#dry-runs).

`mise run test --int --block repo` checks the Markdown links with lychee: internal links offline, and external ones too at `--weekly` (needs the network).

## Git Hook

`mise run setup --hooks` installs the pre-commit hook with [prek](https://prek.j178.dev); plain `setup` never installs or removes it, and `prek uninstall` removes it. On each commit it fixes file hygiene, runs `mise run check --changed` and scans the staged changes for secrets. It is a quick check; CI is the gate. If it fails, run the command it names, stage the fixes and commit again.

## Dependency Policy

- **Updates:** Renovate opens grouped pull requests from `.github/renovate.json5`, including the mise pins in `.mise/conf.d/`. A release must be 7 days old first, so a bad release has time to be pulled; `pnpm-workspace.yaml` enforces the same age locally.
- **pnpm's version** is the `packageManager` field in `package.json`; the mise pin is only the pnpm to start from.
- **New dependencies** need a reason in the pull request, a license on the allowlist in `node:scan`, and an active upstream.
- **Vulnerabilities** are found by `osv-scanner`; an ignore in `.config/osv-scanner.toml` needs a reason and an expiry date.

## Releasing

`release.yml` keeps one pull request, `release: vX.Y.Z`, current with every push to `main`: `.github/scripts/release.mjs` works out the version from the Conventional Commit titles since the last tag, moves `[Unreleased]` in `CHANGELOG.md` into `## [X.Y.Z] - YYYY-MM-DD` and sets `package.json`'s version. Merging it tags the merge commit, creates the GitHub release from that CHANGELOG section and deploys the site: the newest release at `/` and `main` at `/dev/`. Each pull request's build is a downloadable artifact on its run.

A pull request's title becomes its squash commit's subject, so it is a Conventional Commit with an optional known scope (`repo`, `node`, `web`, `deps`, `ci`, `docs` or `release`), such as `feat(web): add the talks page`. The pull request template has only headings and boxes, with no comments, so nothing but what you write reaches the commit.

Running the workflow by hand with `version` (such as `1.0.0` or `0.3.0-rc.1`) forces the next version, and with `cut` (such as `0.2`) creates `release/v0.2` from `main`, whose own release pull request ships patches while `main` moves on. Only the owner of `CHANGELOG.md` in `.github/CODEOWNERS` may do either.

## How publishing works

A merge to `main` doesn't change the live site. It updates the preview at `/dev/`, and the live site changes only when a release is merged:

1. A pull request runs CI. Its build is a downloadable artifact on the run.
2. Merging it to `main` runs `main.yml`: every block at the regression level, then `deploy.yml`, which rebuilds `/dev/` from `main`. The same push makes `release.yml` open or update the `release: vX.Y.Z` pull request.
3. Its checks wait for you: GitHub doesn't run workflows on a pull request a workflow opened until someone approves them. Open the `release: vX.Y.Z` pull request, choose **Approve workflows to run**, and wait for `CI result` and `Title and template`. Do this again after each push to `main` updates it.
4. Merging the release pull request tags the release, creates the GitHub release and deploys again. The root, markurtz.com, is built from the newest `v*` tag; pre-release tags (`-rc`, `-alpha`, `-beta`) never go to the root.

So a change, even a typo fix, reaches markurtz.com with two merges: its own, then the release pull request's. Check it on `/dev/` in between. Before the first release, the root holds `main`'s build. Every Sunday `periodic.yml` redeploys both, so the GitHub numbers refresh without a release.

## Rolling back a release

A `v*` tag never moves or goes (`.github/settings.toml`), and the root always serves the newest version, so you can't point the site back at an older tag. To undo a bad release, ship a newer one without the change:

1. **Revert on `main`.** `git revert <sha>` for the commit or commits that broke the site, in a pull request titled `revert: ...`. A revert is a patch, so after the merge the release pull request reads `release: vX.Y.(Z+1)`.
2. **Merge the release pull request.** The tag and deploy follow. Check the home page and the page that broke.

If `main` already holds other changes that aren't ready to go live, release from the bad tag instead: create `release/vX.Y` from it (`git push origin vX.Y.Z:refs/heads/release/vX.Y`, or use the existing `release/vX.Y`), revert the change there in a pull request, and merge that branch's release pull request. Its patch is now the newest version, so the root serves it, and the release opens a pull request that carries its CHANGELOG section back to `main`. Revert or fix the change on `main` too, or the next release brings it back.

The previous site stays at its tag: to see what was live, check out the tag and run `mise run serve`.

## Launch checklist

Once, for the first release (0.1.0), in this order:

- [ ] **GitHub:** `mise run setup --settings` applied and `mise run scan --settings` reports no drift; Renovate installed ([Setup](#setup)).
- [ ] **Variables:** `SITE_URL`, `MEDIA_BASE` and `CF_ANALYTICS_TOKEN` set ([.github/SECRETS.md](.github/SECRETS.md)).
- [ ] **Media:** the bucket set up and `https://media.markurtz.com/` answering ([Set up the bucket](#set-up-the-bucket-once)); every photo in `apps/web/src/content/media.yaml` that isn't a placeholder uploaded.
- [ ] **Checks:** `mise run check` passes, the lockfiles are committed, and `mise run test --e2e --nightly` passes on your machine (Firefox and WebKit as well as Chromium).
- [ ] **Held facts:** `node .github/scripts/release.mjs held` prints nothing.
- [ ] **Domain:** the steps in [Moving the domain from GitHub Pages](#moving-the-domain-from-github-pages).
- [ ] **Release:** merge the `release: v0.1.0` pull request, and wait for the deploy.
- [ ] **Live checks** on `https://markurtz.com/`: the home page, a photo page, a feed, `sitemap.xml`, `robots.txt` and `/.well-known/security.txt`; `www.markurtz.com` and `/dev/` redirect; the certificate is valid; a visit shows up in Web Analytics.

## Troubleshooting

- **A tool is missing or the wrong version:** run `mise run setup`, then `mise doctor`. Make sure mise is [activated](https://mise.jdx.dev/getting-started.html#activate-mise) in your shell, so the pinned tools come first on your `PATH`.
- **`format --check` says the tokens or the README is out of date:** run `mise run format` and commit the result. Edit `packages/tokens/tokens.json` or `apps/web/src/content/`, never the generated files.
- **Link check failures:** `mise run lint` and `mise run test --int` check local links; `mise run test --int --weekly` checks external ones too. For an external link that is down, wait before adding it to `.config/lychee.toml`.
