<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# infra

The Cloudflare account as [OpenTofu](https://opentofu.org/) files. What it owns, and how the state and tokens work, is in [DEVELOPING.md](../DEVELOPING.md#infrastructure).

## Tasks

```bash
mise run infra:plan       # what would change in the account; saves the plan
mise run infra:apply      # apply that saved plan, exactly as shown
mise run infra:test       # a fake provider, a read-only plan, then the live domains
```

`infra:format`, `infra:lint`, `infra:scan`, `infra:build`, `infra:setup` and `infra:clean` do what they do everywhere. Only `infra:apply` changes anything.

## Files

| File | What it holds |
| :--- | :------------ |
| `versions.tf` | The OpenTofu and provider versions, and the state backend |
| `providers.tf` | The Cloudflare provider |
| `variables.tf` | The account id, and what is switched on |
| `settings.auto.tfvars` | Which environments have their site domain and client routes |
| `storage.tf` | The state bucket and the media bucket |
| `zones.tf` | The three zones, their DNS records and the redirect domains' rules |
| `site.tf` | The site Workers' domains, markurtz.com and dev.markurtz.com |
| `clients.tf` | The client Worker's buckets, KV namespaces and routes, for production and dev |
| `imports.tf` | What was in the account before these files, taken over as it was |
| `tests/unit/` | What the files declare, checked with a fake provider |
| `tests/e2e/` | What the live domains answer |
| `tests/fixtures/` | The changes a plan is expected to show |
