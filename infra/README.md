<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# infra

The Cloudflare account as [OpenTofu](https://opentofu.org/) files. What it owns, and how the state and tokens work, is in [DEVELOPING.md](../DEVELOPING.md#infrastructure).

## Tasks

```bash
mise run //infra:plan         # what would change in the account; saves the plan
mise run //infra:apply        # apply that saved plan, exactly as shown
mise run test --block infra   # a fake provider, a read-only plan, then the live domains
```

`format`, `lint`, `scan`, `build`, `setup` and `clean` do what they do everywhere; run them from this folder, or from the root with `--block infra`. Only `apply` changes anything. From this folder, `mise run plan` and `mise run apply` work too.

## Files

| File                   | What it holds                                                                                                                                  |
| :--------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| `versions.tf`          | The OpenTofu and provider versions, and the state backend                                                                                      |
| `providers.tf`         | The Cloudflare provider                                                                                                                        |
| `variables.tf`         | The account id, and what is switched on                                                                                                        |
| `settings.auto.tfvars` | Which environments have their site domain and client routes                                                                                    |
| `storage.tf`           | The state bucket and the media bucket                                                                                                          |
| `zones.tf`             | The three zones, their DNS records (mail refused on all three) and the redirect rules: the two other domains, `www` and the old `/dev/` folder |
| `security.tf`          | Each zone's TLS and HSTS settings, and every bucket's `r2.dev` address switched off                                                            |
| `site.tf`              | The site Workers' domains, markurtz.com and dev.markurtz.com                                                                                   |
| `clients.tf`           | The client Worker's buckets, KV namespaces and routes, for production and dev                                                                  |
| `imports.tf`           | What was in the account before these files, taken over as it was                                                                               |
| `tests/unit/`          | What the files declare, checked with a fake provider; `ts/` holds the plan check's own tests                                                   |
| `tests/e2e/`           | What the live domains answer                                                                                                                   |
| `tests/fixtures/`      | The changes a plan is expected to show                                                                                                         |
| `.mise/`               | OpenTofu's tools and tasks; `lib/` holds the scripts they share and the plan check                                                             |
| `package.json`         | Vitest and Playwright, for the plan check's tests and the live domains'                                                                        |
