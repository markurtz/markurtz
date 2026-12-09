<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Secrets and Variables

The workflows use the built-in token only, so no secrets are stored. Set the one variable under **Settings > Secrets and variables > Actions > Variables**.

| Name | Kind | Where | Required | Used by | How to create |
| :--- | :--- | :---- | :------- | :------ | :------------ |
| `SITE_URL` | variable | repository | yes | deploy.yml: canonical links, feeds and social tags; a deploy fails while it is unset | The site's public address with a trailing slash, such as `https://example.com/` |

## Bootstrap Checklist

Once, when the repository is set up, and again whenever a maintainer joins:

- [ ] Every maintainer signs in to GitHub with a passkey or a hardware security key (.github/SECURITY.md).
- [ ] `mise run setup --settings` applies .github/settings.toml (an admin `gh auth login` or `GH_TOKEN`).
- [ ] Install Renovate from <https://github.com/apps/renovate> (choose All repositories); `mise run scan --settings` reports it until its dashboard issue or onboarding PR appears.
- [ ] No secret is stored here: the workflows need none.
