<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# infra

The Cloudflare account as [OpenTofu](https://opentofu.org/) files. How the state, tokens and tasks work is in [DEVELOPING.md](../DEVELOPING.md#infrastructure).

| File | What it defines |
| :--- | :-------------- |
| `versions.tf` | The OpenTofu and provider versions, and the state backend |
| `providers.tf` | The Cloudflare provider |
| `variables.tf` | The account id, and what is switched on |
| `settings.auto.tfvars` | Which environments have their site domain and client routes |
| `storage.tf` | The state bucket and the media bucket |
| `zones.tf` | The three zones, their DNS records and the redirect domains' rules |
| `site.tf` | The site Workers' domains, markurtz.com and dev.markurtz.com |
| `clients.tf` | The client Worker's buckets, KV namespaces and routes, for production and dev |
