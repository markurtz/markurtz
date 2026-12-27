<!--
SPDX-License-Identifier: CC-BY-4.0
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

1. `mise run setup --settings` applies `.github/settings.toml` (merge rules, rulesets, environments and labels). It needs an admin: `gh auth login`, or `GH_TOKEN`.
2. Install [Renovate](https://github.com/apps/renovate) and choose **All repositories**. This is the one step no command can do; `setup --settings` and `scan --settings` say so until Renovate's dashboard issue or onboarding pull request appears.

## Verbs

Every command is a mise task. Nine verbs cover everything, in three groups:

| Group     | Command           | What it does                                                                                                                                                                                                                                                                                                                                                                                                            |
| :-------- | :---------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace | `mise run setup`  | Installs the tools and the packages, and never touches the commit hook. `--hooks` also installs the hook; `--lock` only rewrites `mise.lock` and `pnpm-lock.yaml`; `--settings` only applies `.github/settings.toml` to GitHub                                                                                                                                                                                          |
| Workspace | `mise run format` | Rewrites files into their format, and writes the generated files: the brand tokens in `packages/tokens/src/` from its `tokens.json`, the README's site blocks and the tables of `apps/web/src/content/README.md` from `apps/web/src/content/`, the file tables in `.config/README.md` and `.github/WORKFLOWS.md`, and the VS Code settings in `.devcontainer/devcontainer.json` from `.vscode/`. `--check` only reports |
| Workspace | `mise run clean`  | Removes build output and tool caches; `--all` also removes `node_modules`. Never a tracked file or `.env`                                                                                                                                                                                                                                                                                                               |
| Verify    | `mise run lint`   | Static checks, with the type check of every TypeScript project and the repo's scripts and tests                                                                                                                                                                                                                                                                                                                         |
| Verify    | `mise run test`   | Tests by type and level: every type at sanity by default (see [Testing](#testing))                                                                                                                                                                                                                                                                                                                                      |
| Verify    | `mise run scan`   | Secret, tool, dependency, workflow and license scans; `--sarif-dir <dir>` writes SARIF reports. `--settings` only lists what differs between GitHub and `.github/settings.toml`, and whether Renovate is installed                                                                                                                                                                                                      |
| Build     | `mise run build`  | Builds the site into `apps/web/dist/` and bundles the client Worker; `--target dev` builds them as `dev.markurtz.com` runs them: the site a preview kept out of search (`WEB_PREVIEW=1` alone does that), the Worker its dev environment                                                                                                                                                                                |
| Build     | `mise run serve`  | Runs the site's dev server with live reload; `--block api` runs the client Worker, and `--block web --block api` both side by side                                                                                                                                                                                                                                                                                      |
| Build     | `mise run check`  | The quick check: `format --check`, `lint` and `test --unit --smoke`. The commit hook runs `check --changed`                                                                                                                                                                                                                                                                                                             |

File paths limit `format`, `lint` and `check`, such as `mise run format README.md`. `--changed` limits them to the tracked files that differ from `HEAD`, and `test` to the tests related to them. `--block <name>` (repeatable) runs one block's part of any verb, down its tiers, such as `mise run lint --block web`; CI runs each block this way. Every block task takes its verb's whole flag set and ignores the flags that mean nothing to it.

## How the tasks are laid out

The tasks run in three tiers. A root verb runs the same-named task of `repo` and of every project, each in its own folder; such a task runs its own tools and calls the node tasks its files need, passing its paths. Every project keeps its tools and tasks in a `.mise/` of its own beside its code.

| Block      | Kind                 | What it holds                                                                                                                                                                                   | Tasks                                                                                       |
| :--------- | :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------ |
| `repo`     | The root's own block | Every file no project owns: the top-level Markdown, the workflows, `.config/` and `.mise/`, with their tests in `.github/tests/` and `.mise/tests/`                                             | `setup`, `format`, `clean`, `lint`, `test`, `scan`                                          |
| `web`      | App                  | The Astro site in `apps/web/` (`src/`, `src/content/`, `tests/`)                                                                                                                                | `setup`, `format`, `clean`, `lint`, `test`, `build`, `serve`, `scan`                        |
| `api`      | App                  | The client Worker in `apps/api/` ([its README](apps/api/README.md))                                                                                                                             | `setup`, `format`, `clean`, `lint`, `test`, `build`, `serve`, `scan`                        |
| `tests`    | Joined tests         | The tests that need the site and the Worker together, in `tests/` ([Testing Guide](tests/README.md))                                                                                            | `setup`, `format`, `clean`, `lint`, `test`, `scan`                                          |
| `infra`    | App                  | The Cloudflare account as OpenTofu files in `infra/` ([Infrastructure](#infrastructure))                                                                                                        | `setup`, `format`, `clean`, `lint`, `test`, `build`, `scan`, and its own `plan` and `apply` |
| `manage`   | Tool                 | The Site manager and the photo, film and client gallery tools in `tools/manage/` ([its README](tools/manage/README.md)), run only on Mark's machine                                             | `setup`, `format`, `clean`, `lint`, `test`, `scan`                                          |
| `packages` | Libraries            | [icons](packages/icons/README.md), [tokens](packages/tokens/README.md), [media-contract](packages/media-contract/README.md), [content](packages/content/README.md) and `testing`, one job in CI | `setup`, `format`, `clean`, `lint`, `test`, `scan`, in each package                         |
| `node`     | Toolchain, hidden    | pnpm, oxfmt (every JSON, script, style and Astro file), oxlint and the runtime license allowlist                                                                                                | `setup`, `format`, `clean`, `lint`, `scan`                                                  |

Run one block with `--block`, such as `mise run lint --block web` or `mise run test --block packages`, or `cd` into a project and run the verb there. A project's own task has its folder in its name: `mise run //infra:plan`. A node task runs over some paths, such as `mise run //:node:format apps/web/src/`. `mise tasks ls --all` lists every task, and `--hidden` adds the node tasks.

Key locations:

- `.mise/config.toml`: settings, `[env]`, the nine verbs, which only forward their flags and paths, and the shared TypeScript tasks (`ts:<verb>`) every TypeScript project extends.
- `<project>/.mise/config.toml`: a project's tools and tasks, such as `apps/web/.mise/config.toml`; its scripts are in `tasks/` and their helpers in `lib/` beside it.
- `.mise/tasks/repo/` and `.mise/tasks/node/`: the repo's own tasks and the node tasks, one file each. The node tasks set `#MISE hide=true`.
- `.mise/lib/` holds what every project's tasks share: `task.sh` (`step` runs and labels one check, `select_files` picks the files a task works on), `verb.sh` (the root verbs) and the TypeScript tasks' scripts in `ts/`. For `repo:format`, `packages/tokens/src/generate.ts` writes the brand tokens, `.mise/tasks/repo/lib/readme.ts` the README's site blocks and, through `content-guide.ts`, `apps/web/src/content/README.md`, `readmes.ts` the folder READMEs' file tables, and `devcontainer.ts` the dev container's VS Code settings.
- `.mise/tasks/repo/lib/settings.ts` checks `.github/settings.toml` in `repo:lint`, compares it with GitHub in `scan --settings` and applies it in `setup --settings`. `setup --settings` fails when GitHub refused any write. A label, ruleset or environment on GitHub that the file does not name counts as drift, and `setup --settings` never removes one: take it off on GitHub, or add it to the file.
- `.mise/conf.d/`: the root's tool pins (`repo.toml`, `node.toml`); `mise.lock` pins every project's.
- `.config/`: each tool's configuration.

Each folder has a short README: [.config](.config/README.md) (which tool reads which file), [.mise](.mise/README.md) (the layout and how to add a tool, task or helper), [.github](.github/WORKFLOWS.md) (the workflows, actions and settings; named WORKFLOWS.md, because GitHub would show a README there in place of the repository's own) and [.devcontainer](.devcontainer/README.md).

## Where code goes

| Folder      | What goes there                                                                                                                                                 |
| :---------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/`     | Everything that is deployed, one folder each: the site in `apps/web/`, with its words and data in `apps/web/src/content/`, and the client Worker in `apps/api/` |
| `packages/` | Code that two or more of the others import. It never runs by itself                                                                                             |
| `tools/`    | Full packages that are run but never deployed or imported. A tool imports only from `packages/`                                                                 |
| `infra/`    | The Cloudflare account                                                                                                                                          |
| `tests/`    | The tests that need two projects at once: the client Worker with the site's build                                                                               |

Each app, package and tool keeps its own `package.json`, README, `.mise/`, `src/` and `tests/`. Only code that two of them share becomes a package. The lint checks these rules (`apps/web/tests/unit/source/` and `.mise/tests/unit/rules/`).

## Environment

mise loads a local `.env` (ignored by git) if you keep one. The Site manager and the infra tasks read their own variables from it (see [Photos and films](#photos-and-films)). These variables change a run:

| Variable                                                                     | What it does                                                                                                                                                                                                                                                                                                                                                                |
| :--------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SECURITY_OFFLINE`                                                           | 1 makes `scan` skip `mise audit` and osv-scanner and run zizmor offline.                                                                                                                                                                                                                                                                                                    |
| `GH_TOKEN`                                                                   | Lets zizmor run its online audits (read-only is enough).                                                                                                                                                                                                                                                                                                                    |
| `SITE_URL`                                                                   | The site's public address with a trailing slash, for canonical links, feeds, previews and the sitemap.                                                                                                                                                                                                                                                                      |
| `PUBLIC_MEDIA_BASE`                                                          | Where photos and films are served from, with a trailing slash. Unset, every build loads them from `https://media.markurtz.com/` (`siteConfig.media`), so local and test builds show the real photos.                                                                                                                                                                        |
| `PUBLIC_CF_ANALYTICS_TOKEN`                                                  | The Cloudflare Web Analytics token. The beacon loads only in the release's production build, never in `serve` or a preview such as `dev.markurtz.com`.                                                                                                                                                                                                                      |
| `FETCH_METRICS`                                                              | 1 fetches GitHub stars and Google Scholar citations during the build; otherwise, or when a fetch fails, the numbers stored in `apps/web/src/site.config.ts` are used. Both deploys fetch them (their firewall allows GitHub and Scholar); a fetch that fails keeps the stored number and warns on the run. Scholar refuses GitHub's runners, so update `citations` by hand. |
| `GITHUB_TOKEN`                                                               | Optional, for `FETCH_METRICS`: raises GitHub's API rate limit.                                                                                                                                                                                                                                                                                                              |
| `MANAGE_DRIVER`, `R2_*`                                                      | Where a sync uploads, client galleries included: see [Photos and films](#photos-and-films).                                                                                                                                                                                                                                                                                 |
| `CLIENT_SIGNING_SECRET`, `CLIENT_SIGNING_SECRET_DEV`, `R2_CLIENT_BUCKET_DEV` | What client galleries are signed with and uploaded to: see [Client galleries](#client-galleries).                                                                                                                                                                                                                                                                           |
| `CLOUDFLARE_*`, `TOFU_STATE_*`                                               | What `//infra:plan` and `//infra:apply` read: see [Infrastructure](#infrastructure).                                                                                                                                                                                                                                                                                        |
| `WEB_PREVIEW`                                                                | 1 builds the site as a preview, as dev.markurtz.com is built: never indexed or counted.                                                                                                                                                                                                                                                                                     |
| `MEDIA_CHECK`                                                                | 1 makes the site's build ask the media host for every file a record names and fail if one is missing. CI's build sets it; the deploy build always checks.                                                                                                                                                                                                                   |
| `MANAGE_CLIENT_DIR`                                                          | The folder local client galleries go to when `MANAGE_DRIVER` isn't `r2` (`tools/manage/.clients/` otherwise).                                                                                                                                                                                                                                                               |
| `MANAGE_PDFTOPPM`                                                            | Another `pdftoppm` to draw a PDF's cover with, off a Mac.                                                                                                                                                                                                                                                                                                                   |
| `MANAGE_LOCAL`                                                               | Another local settings file for the Site manager. Only the tests set it.                                                                                                                                                                                                                                                                                                    |
| `MANAGE_E2E`                                                                 | 1 lets the Site manager's end-to-end test send a sample gallery to dev ([Check the whole flow on dev](#check-the-whole-flow-on-dev)).                                                                                                                                                                                                                                       |
| `CONTENT_DEPLOYS`                                                            | A repository variable: `off` pauses content going live between releases.                                                                                                                                                                                                                                                                                                    |
| `SECRETS_ALL_BRANCHES`                                                       | 1 makes the secret scan read every branch's history; the security workflow sets it.                                                                                                                                                                                                                                                                                         |
| `WEB_PREVIEW_PORT`, `WEB_DEV_PORT`                                           | The ports the site's browser tests serve the build on (4173) and start the dev server on for the one test that opens it (4322), so two runs on one machine can keep apart.                                                                                                                                                                                                  |

`ASTRO_TELEMETRY_DISABLED` is always on and `WRANGLER_SEND_METRICS` always off (`.mise/config.toml`), so neither the Astro CLI nor wrangler sends usage data of its own.

## Infrastructure

Every Cloudflare resource the site uses is defined in `infra/` and changed with [OpenTofu](https://opentofu.org/). OpenTofu owns the lasting resources: zones, DNS records, redirect rules, each zone's TLS and HSTS settings, buckets (with their `r2.dev` addresses off), KV namespaces, Worker domains and routes. Worker code and the site's files are deployed with wrangler, so a deploy never touches DNS and a DNS change never redeploys the site. The state is one file in the private R2 bucket `markurtz-tofu-state`.

| What OpenTofu owns        | Which                                                                                              |
| :------------------------ | :------------------------------------------------------------------------------------------------- |
| Zones                     | markurtz.com, markjkurtz.com and markkurtzjr.com                                                   |
| DNS records               | Every record in the three zones, but the ones Cloudflare makes for a bucket's or a Worker's domain |
| Redirects                 | markjkurtz.com and markkurtzjr.com to markurtz.com                                                 |
| Buckets                   | `markurtz-media`, `markurtz-clients`, `markurtz-clients-dev` and `markurtz-tofu-state`             |
| KV namespaces             | The client Worker's links, for production and dev                                                  |
| Worker domains and routes | The site's domains and the client Worker's routes, once switched on                                |

One thing is managed in the dashboard: the media bucket's domain, media.markurtz.com ([Set up the bucket](#set-up-the-bucket-once)).

| Task                          | What it does                                                                                                                                                         | Needs                                                               |
| :---------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------ |
| `mise run lint --block infra` | Validates the files. Part of `mise run lint`                                                                                                                         | Nothing                                                             |
| `mise run test --block infra` | `--unit` checks the files with a fake provider, `--int` makes a read-only plan and fails on a change nobody expects, and `--e2e` checks what the live domains answer | Nothing for `--unit` and `--e2e`; `infra:plan`'s tokens for `--int` |
| `mise run //infra:plan`       | Shows what would change in the account and saves the plan to `infra/dist/tfplan`. `--drift` exits 2 when anything would                                              | The read-only token and the state token                             |
| `mise run //infra:apply`      | Applies `infra/dist/tfplan`, exactly as the plan showed it. OpenTofu refuses a saved plan once the state has moved on                                                | The write token and the state token                                 |

Resources that hold data (the zones and the buckets) are marked so OpenTofu refuses to destroy them. A resource that already exists in the account gets an `import` block in `infra/imports.tf`, and its first plan must show it as an import with nothing to add, change or destroy.

Every merge to `main` plans the account against `main`'s `infra/` and applies the plan when it has anything to apply (`plan-check.ts --changes`), so a change whose own merge failed CI goes out with the next merge that passes.

### Set up the state and tokens (once)

1. **Create the state bucket.** In R2, create a bucket named `markurtz-tofu-state` (Standard storage, automatic location) with no public address. `infra/storage.tf` imports it on the first apply.

2. **Make two tokens for the state bucket.** In R2, Manage API tokens, create two API tokens, each on **`markurtz-tofu-state` only**: _State write_ with **Object Read & Write**, for the apply, and _State read_ with **Object Read only**, for every plan. A plan never takes the state's lock, so it needs no write once the state exists; on a new, empty bucket, make the first plan and apply with State write. Copy each one's Access Key ID and Secret Access Key.

3. **Make three Cloudflare API tokens**, each under My Profile, API Tokens, Create Custom Token, and none of them account-wide:
   - _Plan_ (read-only): Account, Workers R2 Storage, Read; Account, Workers KV Storage, Read; Account, Workers Scripts, Read; Account, Account Analytics, Read; Zone, Zone, Read; Zone, Zone Settings, Read; Zone, DNS, Read; Zone, Single Redirect, Read; Zone, Transform Rules, Read; Zone, Workers Routes, Read. Zone resources: the three zones.
   - _Apply_: the same permissions with Edit in place of Read (the API names some of them Write, such as DNS Write).
   - _Deploy_: Account, Workers Scripts, Edit, and nothing else. Only wrangler uses it.

4. **Put them in your `.env`** to plan from your machine:

   ```bash
   CLOUDFLARE_ACCOUNT_ID=<account id>
   CLOUDFLARE_API_TOKEN=<the plan token>
   TOFU_STATE_ACCESS_KEY_ID=<state read access key id>
   TOFU_STATE_SECRET_ACCESS_KEY=<state read secret access key>
   ```

   The apply, deploy and state write tokens go only to GitHub ([.github/SECRETS.md](.github/SECRETS.md)).

### Switch on domains and routes

A Worker's domain or routes can only be made once wrangler has deployed it, so `infra/settings.auto.tfvars` switches each environment on separately:

1. **Dev's site.** Deploy main once (`WEB_PREVIEW=1 SITE_URL=https://dev.markurtz.com/ mise run build --block web`, then `pnpm --dir apps/api exec wrangler deploy --config ../web/wrangler.jsonc --env dev`), add `"dev"` to `enable_site_domains`, and plan and apply. dev.markurtz.com then serves main, never indexed or counted.
2. **The client Worker**, per environment: deploy it (`pnpm --dir apps/api exec wrangler deploy --env dev`, or `--env ""` for production), set its secret, and add the environment to `enable_client_routes`.
3. **Production's site** is on, and has been since 0.2.0 moved the domain to Workers.

## Edit pages

Every page is a folder under `apps/web/src/content/` named by its address, with its words and facts in `page.yaml`, such as `lab/projects/coffee-table/page.yaml` for `/lab/projects/coffee-table/`; a recipe or build guide adds its Cooklang file beside it. The label lists (a project's types, a talk's tags, the media tags) with the filters built from them, and the weights, are in `apps/web/src/content/site.yaml`. `apps/web/src/content/README.md` lists every kind of page and what each key takes.

Run `manage` to edit them on the site itself: open a page and press ⌥E. Each pause in typing writes the file at once, and a value the site would refuse is held in its field with the reason. Settings, in the panel's menu, renames or merges a label across every page and filter that uses it, and sets the weights. Gear is picked from Toolkit's names, so add a new piece on Toolkit's page first. The [Site manager's README](tools/manage/README.md) has the details. Commit the files in a content pull request ([Content goes live without a release](#content-goes-live-without-a-release)).

## Photos and films

Photos and films live in a Cloudflare R2 bucket, served at `media.markurtz.com`. The originals stay on your machine. Each item that has files (an album, a Lab project, a recipe, a talk, a paper or a hosted post) has a record, `media.yaml` in its page folder `apps/web/src/content/<page path>/`, such as `studio/albums/antarctica/media.yaml`: its numbered files, their sizes and facts, and its last ten runs. The site reads its pictures and films from the records, and you commit them. The [Site manager](tools/manage/README.md) keeps them: it fixes the facts inside your files, makes items and changes their records, and sends pictures, films, PDFs and downloads up. Each job shows what it would change before it changes anything. How each job works, and what each kind of file becomes, is in its README.

### Set up the bucket (once)

1. **Create the bucket.** In the Cloudflare dashboard, open R2 and create a bucket named `markurtz-media` (Standard storage, automatic location). Leave its `r2.dev` public address turned off.

2. **Connect the domain.** In the bucket's Settings, under Custom Domains, connect `media.markurtz.com`. This needs markurtz.com's DNS on Cloudflare. Wait until the domain shows Active.

3. **Make a token for your two buckets only.** Create a second bucket, `markurtz-clients`, the same way but with no public address or domain: it stays private, for client galleries. Then in R2, open Manage API tokens and create an API token with **Object Read & Write**, applied to **`markurtz-media` and `markurtz-clients` only**. Copy the Access Key ID and the Secret Access Key (the secret is shown once), and the Account ID from the R2 overview.

4. **Put the token in your `.env`, and nowhere else.** It never goes in GitHub or CI: uploads only run on your machine, and the Site manager refuses to upload when `CI` is set.

   ```bash
   MANAGE_DRIVER=r2
   R2_ACCOUNT_ID=<account id>
   R2_BUCKET=markurtz-media
   R2_ACCESS_KEY_ID=<access key id>
   R2_SECRET_ACCESS_KEY=<secret access key>
   PUBLIC_MEDIA_BASE=https://media.markurtz.com/
   R2_CLIENT_BUCKET=markurtz-clients
   ```

5. **Set the repository variable.** Once `https://media.markurtz.com/` answers, add a repository **variable** (not a secret) named `MEDIA_BASE` with that address, under Settings, Secrets and variables, Actions, Variables. The deploy passes it to the build as `PUBLIC_MEDIA_BASE`.

### What the site does with records

A file's number is its folder on the media host and never changes: `studio/albums/antarctica/01/1600-3fa9c2e1.webp`. The last part is the version, 8 characters of a hash of the picture's pixels and the way its files are made, so a re-edited photo has a new address and nothing needs a cache purge. A film is `<item>/<number>/video-1080p-<version>.mp4` (and `video-2160p-<version>.mp4` for a 4K one), with a poster `poster-<version>.jpg` beside it; the player plays the 4K copy on screens wider than 1920 pixels.

A draft item, or a draft file, is left off every page, search, the sitemap and feeds. A talk shows its slides and a paper links its PDF once Publish has sent them; a Lab project lists its PDFs and other files under Downloads.

Every picture needs alt text, a license and a blurred preview (a 16-pixel-wide WebP of under 600 bytes, shown behind the photo while it loads), and the content check fails without them. The pictures the site itself uses, such as the portrait, are Home's: add them in the Site manager on Home's Pictures, like any page's, and the first of Home's covers is the portrait Home and About show. Until one is set there is no portrait. The coming-soon placeholder is a drawing in the site's code. A picture starts with the license of its page's kind: an album's, project's, recipe's or experiment's photos are CC BY-NC 4.0, and the site's own pictures, a talk's and a post's are all rights reserved.

The deploy build checks that every recorded file is on the media host, fails if one is missing, and crops each photo's link preview from it. CI's build makes the same check (`MEDIA_CHECK=1`), so a pull request whose records name a file that isn't uploaded yet fails before it merges; run `MEDIA_CHECK=1 mise run build --block web` to check by hand. Local builds never call the media host, and no build but the deploy's crops previews from it: their pages still show the real photos, but the link previews use the placeholder.

### Tag photos in Lightroom

Tags say who is in a photo, what it shows and which scene it belongs to.

1. In Lightroom, make three top-level keywords: **Who** (people and pets, such as `Who > Smith family > Ana` or `Who > Pets > Rex`), **What** (what it shows, wild animals included, such as `What > Animals > Birds > Penguin`) and **Scene** (a trip's theme or a part of the day, such as `Scene > Wildlife` or `Scene > Reception > First dance`). Nest them as deep as you like: a tag is its full path under its group, and every level counts, so `Birds` finds every bird and `Smith family` every Smith. A level in square brackets, such as `Who > [Clients] > Smith wedding`, only organizes Lightroom's list: it never leaves the files, so that tag is `Smith wedding`.
2. Names Lightroom's face recognition gave show in the Site manager: a picture's details add them as Who tags, and Settings, Faces tags every picture a face is in, after you check each one.
3. Each tag needs to be in its list under `labels.media` in `apps/web/src/content/site.yaml`, by its path (`Animals|Birds|Penguin`). A tag the list doesn't have stays off the record until you add it on the album's page. Renaming, merging and retiring a tag, or a whole level of tags, changes it in every record and in the lists.

Tags are public: the pages show them, and a tag on enough photos to be one of Studio's filters opens the site search for it. To keep someone private, leave them untagged. A public picture or film that names a person under Who (pets aside) needs a model release: set **Model Release Status** in Lightroom's IPTC Extension panel to Unlimited or Not Applicable. A Limited release may not cover the site, so it doesn't count. Syncing and the site build refuse a named person with no release, even with gaps allowed.

### Send pictures, films and files

1. **In Lightroom,** rate and label as you like, and export JPEGs with Metadata set to **All Metadata** (sync reads the stars, color label and keywords, and the RAW's sidecar where the export lacks them).
2. **In the Site manager** (`manage`), open the album's page and work through its Pictures row: attach the export folder, fill in places, times, alt text and tags, and tick the pictures that go. Nothing is written to a file, and nothing is sent, until you have seen what would change.
3. **Publish** uploads the ticked pictures, then opens a content pull request of the content files alone, which merges itself once its checks pass ([Content goes live without a release](#content-goes-live-without-a-release)). markurtz.com shows the pictures once it merges.

Which pictures go, what holds one back and what each file becomes are in the [Site manager's README](tools/manage/README.md#syncing). A sync never writes `toolkit/page.yaml`: a camera or lens Toolkit doesn't list is named in the run's notes, with the line to add.

A picture's web copies carry what the site shows, and nothing else: no GPS, serial numbers, owner's name, edit history, face regions or street lines (the README lists exactly what goes). PDFs and downloads go up exactly as they are, so check a PDF's own author and details before sending it. A Lab project's downloads save as files rather than open in the browser: a response header rule on `media.markurtz.com` (`infra/storage.tf`) sends them with `Content-Disposition: attachment`, as browsers ignore the site's `download` attribute for a file on another address. Papers' and talks' PDFs still open in the browser.

### Keep the host tidy

In the Site manager's Settings, Storage has Verify uploads, which checks the host for files a record names but the host lacks and for stray files, and Delete old copies, which cleans up old copies once no content markurtz.com showed in the last 30 days used them. Each one shows what it would do first. It reads those deploys from GitHub with `gh`, so sign in with `gh auth login` first; while it can't read them, it deletes nothing. Removing an item takes it away whole: its record and its own file in the site go, and its copies wait for a clean-up.

## Client galleries

A client gets one link, `https://markurtz.com/studio/clients/#<token>`, that opens their gallery with the rights Mark gave it. From there they can share any photos, or the whole gallery, with links of their own. The client Worker in `apps/api/` checks every link on every request and serves the photos from the private bucket `markurtz-clients`; nothing about a client is ever in this repo. Galleries are run from your machine with the Site manager, which refuses to run in CI.

### Set up (once)

1. **Make the dev bucket and widen the token.** Create `markurtz-clients-dev` like `markurtz-clients` ([Set up the bucket](#set-up-the-bucket-once)), and add it to the R2 token's buckets. `infra/clients.tf` imports or creates both.

2. **Make a signing secret per environment**, at least 32 characters, such as `openssl rand -base64 48`. Give each to its Worker, then keep a copy in your `.env`, which mints links with it:

   ```bash
   env -u CLOUDFLARE_API_TOKEN pnpm --dir apps/api exec wrangler secret put SIGNING_SECRET --env ""
   env -u CLOUDFLARE_API_TOKEN pnpm --dir apps/api exec wrangler secret put SIGNING_SECRET --env dev
   ```

   `env -u` drops the read-only plan token your `.env` gives a shell where mise is active: wrangler would use it over your `wrangler login` and refuse the write. The Site manager drops it the same way when it calls wrangler.

   ```bash
   CLIENT_SIGNING_SECRET=<production secret>
   CLIENT_SIGNING_SECRET_DEV=<dev secret>
   R2_CLIENT_BUCKET_DEV=markurtz-clients-dev
   ```

3. **Log wrangler in** with `pnpm --dir apps/api exec wrangler login`: listing and revoking links read and write the Worker's KV namespace through it.

### Deliver a gallery

Galleries go to `studio/clients/<name>` through the Site manager's Clients page (New gallery, then Photos and Send), with `MANAGE_DRIVER=r2` in your `.env`; without it they go to a local folder (`tools/manage/.clients/`, or `MANAGE_CLIENT_DIR`), to try a run: the local client Worker (`mise run serve --block api`) keeps its own bucket, so a local gallery's link opens nothing there. To see a gallery as a client will, use Show on the site on its page, which opens it on the dev site without sending anything; to try a real link, send it to dev and open the link on dev.markurtz.com. A folder needs no more than its photos, tagged in Lightroom as for Studio ([Tag photos in Lightroom](#tag-photos-in-lightroom)): each photo's top-level Scene keyword is its part of the day, a heading on the gallery's timeline (`Scene > Ceremony > Vows` is in Ceremony), in the order the photos were taken. A new part starts wherever the Scene changes, so a Scene the day comes back to, such as a second round of dancing, gets a heading of its own. A photo with no Scene stays in the part before it; one with several goes by its most specific Scene, and on a tie stays in the part it's in. Organizing levels in square brackets are left out here too. Who, What and Scene, at every level, plus each photo's town, are the portal's filters, so `Who > Smith family` finds every Smith. The gallery is titled after the folder and dated by its first photo; for another title, a place or a cover, put a `gallery.yaml` beside the photos (git ignores the name everywhere):

```yaml
title: Alex and Sam
place: Lakeside Inn
date: 2026-06-14
cover: DSC_0412.jpg # optional; the first photo otherwise
```

Tags are never required: a gallery with none is one part, and a filter with nothing to choose is left out of the Filter menu. A client gallery is private, so it needs no model releases. Then send the folder to `studio/clients/smith-wedding`, and make a client link to it in Links.

Only the photos ticked for the gallery go, as for an album. Photos are matched by their pixels, so a run sends only what is new, re-edited or missing from the bucket, and a renamed photo keeps its place. New photos join a new dated delivery; photos already there keep theirs. A photo gone from the folder stays in the gallery: take it out by name, which deletes its files at once. A gallery takes pictures (JPEG, TIFF, PNG or WebP; export HEIC first) and films: a film goes up as a 1080p H.264 copy (and a 4K one for a film that big), with its grid, viewer and share sizes made from its poster frame, and the portal plays it in the viewer. Its original goes up for download and the zip with its pixels as they are and its other metadata cleared, so no GPS, serial number or owner goes; a photo also gets its Share and Screen JPEGs, and its print file when it has one (the Site manager's README has the details).

| In the panel         | What it does                                                                                                                                                                                                        |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Photos, then Send    | Sizes every new photo or film (grid, viewer and the 600×315 share crop; a film also gets its copies), uploads them with the originals, makes the Share and Screen zips for "Download all" and writes `gallery.json` |
| Links, then New link | A new client link: it can download originals and the zips or not, share single photos or sets of them or not, end after some days, and carry a note saying what it is for                                           |
| Links                | Every client link, live or not, and the shares each has made                                                                                                                                                        |
| Revoke               | Turns a client or share link off for good, within a minute. Revoking a client link ends its shares too                                                                                                              |
| Delete               | Deletes its files and revokes its links, once its address is typed out                                                                                                                                              |

A gallery is named by its page path, `studio/clients/<name>`. With Writes go to set to Dev in Settings, each of them works on the dev bucket and secret instead, for sample galleries only.

A zip over 4.9 GB is too big for one upload, so a gallery that large has no such zip, and "Download all" downloads photo by photo, as Share or Screen. So does a gallery whose folder no longer has every photo.

### Check the whole flow on dev

Before a release, `MANAGE_E2E=1 mise run test --block manage --e2e` sends a sample gallery to the dev bucket, opens its link on dev.markurtz.com, revokes the link, waits for the Worker to refuse it, then removes the gallery. It needs the dev keys in your `.env` and the dev client Worker switched on, and it never runs in CI.

### Limits

Workers KV's free plan allows 1,000 writes and 1,000 listings a day across the whole account, counted to midnight UTC. Making or deleting a share is one write each, and so is minting or revoking a link. One client link can make about 30 shares an hour and 100 a day, and list, make or delete at most 10 a minute; after that the page says when to try again. A deleted share's record stays a day, so the day's count includes it. If the day's writes run out, galleries still open, but no link can be made, deleted or revoked until midnight UTC. The namespaces are in `infra/clients.tf`.

### Rotate the signing secret

If a secret might have leaked, every link signed with it can be forged. Set a new one with `wrangler secret put` and in your `.env`, then make each live gallery's client links again (listing client links gives them) and send them out. Old links, and the shares made from them, stop at once.

## Domain and page counts

Cloudflare Workers serves the site: the newest release's code with main's content at `markurtz.com`, and main at `dev.markurtz.com`, each a Worker custom domain that OpenTofu makes (`infra/site.tf`), with its own DNS record and certificate. The client Worker answers `/clients/api/*` and `/s/*` on each host through routes (`infra/clients.tf`). markkurtzjr.com and markjkurtz.com redirect to markurtz.com through Cloudflare Redirect Rules, and so does `www.markurtz.com`. The old `/dev/` folder, where GitHub Pages served main, redirects to the same path on `dev.markurtz.com` (`infra/zones.tf`).

### DNS records

Every record in the three zones is in `infra/zones.tf`, and OpenTofu changes them; don't edit them in the dashboard. The custom domains add their own records for `markurtz.com` and `dev.markurtz.com`, and R2 adds `media` when the bucket's custom domain is connected. `www` is a proxied placeholder, so its redirect rule answers. None of the three domains sends mail, so each has a null SPF record (`v=spf1 -all`) and DMARC `p=reject`: nobody can send mail as them. Each zone uses Full (strict) TLS, sends HTTP on to HTTPS, refuses TLS older than 1.2 and sends HSTS for a year (`infra/security.tf`).

### Page counts

[Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/) counts visits with no cookies, so there is no consent banner. To set it up:

1. In Cloudflare, open Web Analytics, add a site, choose the option for sites not proxied through Cloudflare, and enter `markurtz.com`.
2. Copy the token from the snippet it shows. Leave the snippet itself: the site writes its own beacon tag, which its CSP allows.
3. Add a repository **variable** named `CF_ANALYTICS_TOKEN` with the token. It ships in every page, so it isn't a secret.
4. Set data retention to the shortest it offers.

The deploy passes the token to the build, and only the release's build uses it, so `dev.markurtz.com`, pull request builds and `serve` never count. Without the variable, no beacon loads.

## Quality Checks

- **Formatting:** [rumdl](https://rumdl.dev) for Markdown, [yamlfmt](https://github.com/google/yamlfmt) for YAML, [tombi](https://tombi-toml.github.io/tombi/) for TOML, [shfmt](https://github.com/mvdan/sh) for shell and [oxfmt](https://oxc.rs/docs/guide/usage/formatter) for JSON, JavaScript, TypeScript, CSS, Astro and HTML. `format --check` also fails when a generated file (see [Verbs](#verbs)) is out of date.
- **Linting:** rumdl, [yamllint](https://yamllint.readthedocs.io/), tombi, [ShellCheck](https://www.shellcheck.net/), [typos](https://github.com/crate-ci/typos), [jactionlint](https://github.com/jdx/jactionlint), [reuse](https://reuse.software) for licensing, [lychee](https://lychee.cli.rs) for local links, [oxlint](https://oxc.rs/docs/guide/usage/linter) and `astro check`. Besides the tools, `lint` checks:
  - the tool lockfile: every tool and platform has an entry in the root `mise.lock`, and there is no `actions.lock` (the workflows pin actions by SHA);
  - the shape of `.github/settings.toml` (`.mise/tasks/repo/lib/settings.ts`);
  - the CHANGELOG: `## [Unreleased]` first, then each release newest first, and no list line under `[Unreleased]` over 240 characters (a `**Breaking:**` line aside);
  - the folder READMEs' file tables: no row may still say `TODO`;
  - colors: every color in the site comes from `packages/tokens/tokens.json`, as a `var()` or `color-mix()` of one in CSS, or the same hex elsewhere (`@markurtz/tokens` has them for scripts).
- **After the build:** `web:build` fails on a class in `apps/web/src/styles` that nothing renders.
- **Scans:** [gitleaks](https://github.com/gitleaks/gitleaks), `mise audit`, [osv-scanner](https://google.github.io/osv-scanner/), [zizmor](https://docs.zizmor.sh/) and the runtime license allowlist. CI also runs [CodeQL](https://codeql.github.com/) and, on pull requests, GitHub's dependency review.

## Testing

`mise run test` takes types (`--unit`, `--int`, `--e2e`; none runs all three) and a level (`--smoke`, `--sanity` by default, `--regression`, `--nightly`, `--weekly`), plus `--changed` and `--cov`. The commit hook runs smoke; pull requests run sanity, `main` regression, the nightly run nightly and Sunday's run weekly. Browser runs answer the media host with fixtures, except tests tagged `@live`, which load the real one, and the live checks of `dev.markurtz.com` and the domains. [tests/README.md](tests/README.md) is the testing guide: the tiers, the intent and cadence tags, coverage, the shared setup and the template for a new test.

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

`release.yml` keeps one pull request, `release: vX.Y.Z`, current with every push to `main`: `.github/scripts/release.mjs` works out the version from the Conventional Commit titles since the last tag, moves `[Unreleased]` in `CHANGELOG.md` into `## [X.Y.Z] - YYYY-MM-DD` and sets `package.json`'s version. Merging it tags the merge commit, creates the GitHub release from that CHANGELOG section and deploys the release to `markurtz.com`. Each pull request's build is a downloadable artifact on its run.

A pull request's title becomes its squash commit's subject, so it is a Conventional Commit with an optional known scope (a block: `repo`, `node`, `web`, `api`, `manage`, `tests`, `packages` or `infra`; or `deps`, `ci`, `docs` or `release`), such as `feat(web): add the talks page`. A change to content alone is titled `content:`, such as `content: add the Antarctica album`: it never bumps the version, and the next release lists it under **Content** in its notes and its CHANGELOG section. The pull request template has only headings and boxes, with no comments, so nothing but what you write reaches the commit.

Running the workflow by hand with `version` (such as `1.0.0` or `0.3.0-rc.1`) forces the next version, and with `cut` (such as `0.2`) creates `release/v0.2` from `main`, whose own release pull request ships patches while `main` moves on. Only the owner of `CHANGELOG.md` in `.github/CODEOWNERS` may do either.

## How publishing works

Code and content go live in different ways. Content is `apps/web/src/content/`: the words and the records of the photos and files on the media host. Code is everything else, the content's schema included. markurtz.com always runs the newest release's code with the content on `main`.

1. A pull request runs CI. A change to content alone runs at the smoke level: the content checks, the build, and the smoke pages. A pull request that changes content also builds it with the newest release's code, and its PR report says whether the content goes live on merge or waits for a release. That never blocks the merge. Its build is a downloadable artifact on the run.
2. Merging it to `main` runs `main.yml`: every block at the regression level, then `deploy.yml`, which deploys `main` to `dev.markurtz.com`. When the merge changed content, it then deploys markurtz.com too: the newest release's code with the merged content.
3. A change to code waits for a release. The same push makes `release.yml` open or update the `release: vX.Y.Z` pull request. Its checks start on their own: a pull request the built-in token opens starts no run, so `release.yml` dispatches `pr.yml` and `pr-hygiene.yml` on its branch after each push to `main` updates it. Wait for `CI result` and `Title and template`. GitHub may also offer **Approve workflows to run** on the pull request; the dispatched runs already report both required checks, so it isn't needed.
4. Merging the release pull request tags the release, creates the GitHub release and deploys that release's code to markurtz.com, once, with the content on `main`. Pre-release tags (`-rc`, `-alpha`, `-beta`) never go to markurtz.com.

So a typo fix in content reaches markurtz.com with its own merge, and a code change with two merges: its own, then the release pull request's. Check either on `dev.markurtz.com` in between. Every Sunday `periodic.yml` redeploys both, so the GitHub numbers refresh without a release. A deploy never takes content back: a deploy whose content is older than what is live keeps what is live.

### Content goes live without a release

Push the branch, then open its pull request with auto-merge on, and it merges and goes live once its checks pass. The editor opens with the pull request template: put the title, such as `content: add the Antarctica album`, on the first line, and fill in the template below it.

```bash
gh pr create --editor && gh pr merge --auto --squash
```

A content pull request changes nothing outside the content folder; `Title and template` fails a `content:` title on any other file. Content waits, and markurtz.com keeps what it has, when the content has a held fact (`⟦…⟧` or `[confirm …]`), or when it doesn't build with the released code, such as a new field that only `main`'s code knows. One open issue, **Content waiting on a release**, then says why and lists the files. A release in the meantime still goes out: its code goes live with the content that is live, and the client Worker only ever deploys together with the site. The next content merge, release or Sunday redeploy tries again, as does a rerun of the deploy, and the issue closes itself once the content goes live. A build that fails with the content that is live too fails the run instead, since then the code or the tools are at fault. So does a release or a Sunday redeploy whose code can't go live with the live content either while newer content waits on a held fact: nothing went live, so the run says so. Each deploy that puts content live notes the content's commit on its GitHub deployment (`Live content <sha>`), and what is live is read from those notes alone, so a deploy whose content waited never counts as live, nor does a note left by a deploy off `main`. A deploy that can't read those notes, even after trying again, stops rather than guess what is live. After each deploy, the live check opens the home page and each page whose content changed, and fails the run if one doesn't answer with its title.

### Take content back

- **Revert it.** `git revert <sha>` for the content commit, in a pull request titled `content: revert ...` that changes only content. It is itself a content change, so it goes live when it merges, and like any content it never counts toward the next version.
- **Pause content.** Set the `CONTENT_DEPLOYS` repository variable to `off` ([.github/SECRETS.md](.github/SECRETS.md)). Merges then no longer change markurtz.com's content, and a release or the Sunday redeploy keeps the content that is live. Delete the variable to go on; the next content merge deploys everything on `main`.

## Rolling back a release

A `v*` tag never moves or goes (`.github/settings.toml`), and the root always serves the newest version, so you can't point the site back at an older tag. To undo a bad release, ship a newer one without the change:

1. **Revert on `main`.** `git revert <sha>` for the commit or commits that broke the site, in a pull request titled `revert: ...`. A revert is a patch, so after the merge the release pull request reads `release: vX.Y.(Z+1)`.
2. **Merge the release pull request.** The tag and deploy follow. Check the home page and the page that broke.

If `main` already holds other changes that aren't ready to go live, release from the bad tag instead: create `release/vX.Y` from it (`git push origin vX.Y.Z:refs/heads/release/vX.Y`, or use the existing `release/vX.Y`), revert the change there in a pull request, and merge that branch's release pull request. Its patch is now the newest version, so the root serves it, and the release opens a pull request that carries its CHANGELOG section back to `main`. Revert or fix the change on `main` too, or the next release brings it back.

To see what was live at a deploy, take its release tag's code and its commit's content: the deploy run's summary names both (`root: vX.Y.Z's code, abc1234's content`). In a worktree of the tag, copy in that commit's content and serve it:

```bash
git worktree add /tmp/live vX.Y.Z && cd /tmp/live
rm -rf apps/web/src/content
git archive abc1234 -- apps/web/src/content | tar -x
mise run serve
```

## Troubleshooting

- **A tool is missing or the wrong version:** run `mise run setup`, then `mise doctor`. Make sure mise is [activated](https://mise.jdx.dev/getting-started.html#activate-mise) in your shell, so the pinned tools come first on your `PATH`.
- **`format --check` says the tokens or the README is out of date:** run `mise run format` and commit the result. Edit `packages/tokens/tokens.json` or `apps/web/src/content/`, never the generated files.
- **Link check failures:** `mise run lint` and `mise run test --int` check local links; `mise run test --int --weekly` checks external ones too. For an external link that is down, wait before adding it to `.config/lychee.toml`.
