<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Secrets and Variables

Most workflows use the built-in token only. The Cloudflare deploys and the infra plan and apply use the secrets below, each kept in a GitHub environment that only the branches it names can use. Set variables under **Settings > Secrets and variables > Actions > Variables**, and each secret in its environment under **Settings > Environments**. Every Cloudflare job stays off until its variable is set, so the workflows run without them.

| Name | Kind | Where | Required | Used by | How to create |
| :--- | :--- | :---- | :------- | :------ | :------------ |
| `SITE_URL` | variable | repository | no | workers.yml: markurtz.com's canonical links, feeds and social tags, and the address its live check visits; unset, the build uses `siteConfig.url` (`https://markurtz.com/`) | `https://markurtz.com/`: the site's public address, with its trailing slash |
| `MEDIA_BASE` | variable | repository | no | workers.yml: where photos and films load from; unset, the build uses `siteConfig.media` (`https://media.markurtz.com/`) | The R2 bucket's public address with a trailing slash (its custom domain, from the bucket's Settings in Cloudflare; keep its `r2.dev` address turned off) |
| `DEPENDENCY_REVIEW_ENABLED` | variable | repository | no | pr.yml: runs dependency review on a private repo, which needs GitHub Advanced Security; public repos always run it | `true` once the repo has GitHub Advanced Security; leave it unset otherwise |
| `CF_ANALYTICS_TOKEN` | variable | repository | no | workers.yml: page counts in the root build only; unset, no beacon loads | In Cloudflare, Web Analytics → Add a site → "Sites not proxied through Cloudflare", then copy the token from the snippet. It ships in every page, so it isn't a secret |
| `CLOUDFLARE_ACCOUNT_ID` | variable | repository | for Cloudflare | workers.yml, pr.yml, main.yml, periodic.yml: the account the deploys and plans act on | The account id from the Cloudflare dashboard's overview. Not a secret |
| `SITE_WORKERS` | variable | repository | no | workers.yml, main.yml, periodic.yml: which site Workers deploy, `dev` and or `production`; a content merge deploys only with `production` in it, and the nightly dev check runs only with `dev` in it | Add an environment once its first deploy is done ([DEVELOPING.md](../DEVELOPING.md#switch-on-domains-and-routes)) |
| `CLIENT_WORKERS` | variable | repository | no | workers.yml, periodic.yml: which client Workers deploy, and whether the nightly run tests dev | As `SITE_WORKERS`, once the environment's bucket, KV namespace and secret exist |
| `CONTENT_DEPLOYS` | variable | repository | no | main.yml, workers.yml: `off` pauses content: a merge no longer deploys markurtz.com's content, and a release or the Sunday redeploy keeps the content that is live | Unset, content goes live with each merge. Set it to `off` to hold markurtz.com's content where it is while you sort out a problem, and delete it to go on ([DEVELOPING.md](../DEVELOPING.md#take-content-back)) |
| `INFRA` | variable | repository | no | pr.yml, main.yml, periodic.yml: `on` plans infra/ changes on pull requests, applies them on merge and checks for drift on Sundays | `on` once the state bucket and tokens are set up ([DEVELOPING.md](../DEVELOPING.md#set-up-the-state-and-tokens-once)) |
| `CF_DEPLOY_TOKEN` | secret | environments `cloudflare-dev` and `cloudflare-production` | for Workers | workers.yml: wrangler's deploys | The *Deploy* token ([DEVELOPING.md](../DEVELOPING.md#set-up-the-state-and-tokens-once)) |
| `CLIENT_SIGNING_SECRET_DEV` | secret | environment `cloudflare-dev` | for the nightly dev check | periodic.yml: mints a two-hour link to dev's sample gallery | The dev client Worker's signing secret, the same value as `wrangler secret put SIGNING_SECRET --env dev`. Never the production secret |
| `DEV_LINK_KEY` | secret | environments `cloudflare-dev` and `dev-check` | for the nightly dev check | periodic.yml: seals the two-hour link between the job that makes it and the job that opens it in the browsers, which holds no other secret | Any long random value, the same in both environments: `openssl rand -hex 32` |
| `CF_PLAN_TOKEN` | secret | environment `infra-plan` | for infra | pr.yml, periodic.yml: `//infra:plan` | The read-only *Plan* token |
| `CF_APPLY_TOKEN` | secret | environment `infra` | for infra | main.yml: `//infra:apply` | The *Apply* token |
| `TOFU_STATE_ACCESS_KEY_ID` | secret | environments `infra-plan` and `infra` | for infra | pr.yml, main.yml, periodic.yml: the OpenTofu state | The Access Key ID of an R2 token for `markurtz-tofu-state` only: in `infra-plan` the *State read* token, which can't change the state a pull request's plan reads; in `infra` the *State write* token |
| `TOFU_STATE_SECRET_ACCESS_KEY` | secret | environments `infra-plan` and `infra` | for infra | pr.yml, main.yml, periodic.yml: the OpenTofu state | That token's Secret Access Key |

## Bootstrap Checklist

Once, when the repository is set up:

- [ ] `mise run setup --settings` applies .github/settings.toml (an admin `gh auth login` or `GH_TOKEN`).
- [ ] Install Renovate from <https://github.com/apps/renovate> (choose All repositories); `mise run scan --settings` reports it until its dashboard issue or onboarding PR appears.
- [ ] Cloudflare: the secrets above in their environments, then `INFRA`, `SITE_WORKERS` and `CLIENT_WORKERS` as each part is ready.
