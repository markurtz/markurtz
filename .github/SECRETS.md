<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Secrets and Variables

The workflows use the built-in token only, so no secrets are stored. Set the variables under **Settings > Secrets and variables > Actions > Variables**.

| Name | Kind | Where | Required | Used by | How to create |
| :--- | :--- | :---- | :------- | :------ | :------------ |
| `SITE_URL` | variable | repository | yes | deploy.yml: canonical links, feeds and social tags; a deploy fails while it is unset | `https://markurtz.com/`: the site's public address, with its trailing slash |
| `MEDIA_BASE` | variable | repository | no | deploy.yml: where photos and films load from; unset, the build uses `siteConfig.media` (`https://media.markurtz.com/`) | The R2 bucket's public address with a trailing slash (its custom domain or `r2.dev` address), from the bucket's Settings in Cloudflare |
| `DEPENDENCY_REVIEW_ENABLED` | variable | repository | no | pr.yml: runs dependency review on a private repo, which needs GitHub Advanced Security; public repos always run it | `true` once the repo has GitHub Advanced Security; leave it unset otherwise |
| `CF_ANALYTICS_TOKEN` | variable | repository | no | deploy.yml: page counts in the root build only; unset, no beacon loads | In Cloudflare, Web Analytics → Add a site → "Sites not proxied through Cloudflare", then copy the token from the snippet. It ships in every page, so it isn't a secret |

## Bootstrap Checklist

Once, when the repository is set up, and again whenever a maintainer joins:

- [ ] Every maintainer signs in to GitHub with a passkey or a hardware security key (.github/SECURITY.md).
- [ ] `mise run setup --settings` applies .github/settings.toml (an admin `gh auth login` or `GH_TOKEN`).
- [ ] Install Renovate from <https://github.com/apps/renovate> (choose All repositories); `mise run scan --settings` reports it until its dashboard issue or onboarding PR appears.
- [ ] No secret is stored here: the workflows need none.
