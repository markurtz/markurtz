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
mise run test --block infra   # a fake provider, then a read-only plan where there are credentials
mise run test --block infra --e2e --nightly   # what the live domains answer
```

`format`, `lint`, `scan`, `build`, `setup` and `clean` do what they do everywhere; run them from this folder, or from the root with `--block infra`. `build` only checks the files are valid and never reaches Cloudflare. Only `apply` changes the Cloudflare account. From this folder, `mise run plan` and `mise run apply` work too.

## Operations

**A change you mean to make.** A plan that would change or destroy something fails the checks unless the resource's address is named in `tests/fixtures/expected-changes.json`, under `change` or `destroy`. Name it in the same pull request as the change. Merging to main plans and applies it. Then take the address out again in a second pull request, so the next surprise still fails.

**Drift.** Each week the Infra drift job runs `mise run //infra:plan --drift`, which exits 2 when the account no longer matches these files. Read the plan it prints. If the change in the account is wanted, write it into the files. If it isn't, `mise run //infra:apply` puts the account back.

**A provider update.** After changing the provider's version in `versions.tf`, run `mise run setup --lock --block infra` to rewrite `.terraform.lock.hcl` with the checksums for every platform, and commit it with the change. No other command rewrites that file: each refuses a provider whose checksum isn't in it.

**Rebuilding a lost state.** `imports.tf` brings back what was in the account before these files. Everything OpenTofu made itself is still in the account too (the `www` records and rules, the mail records and each zone's null MX, the Worker domains and routes, each bucket's `r2.dev` switch, the media downloads rule), and a fresh apply fails on each as a duplicate. Add an `import` block for each of those, by the id Cloudflare shows for it, plan until only imports are left, then apply.

## Files

| File                   | What it holds                                                                                                                                  |
| :--------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| `versions.tf`          | The OpenTofu and provider versions, and the state backend                                                                                      |
| `providers.tf`         | The Cloudflare provider                                                                                                                        |
| `variables.tf`         | The account id, and what is switched on                                                                                                        |
| `settings.auto.tfvars` | Which environments have their site domain and client routes                                                                                    |
| `storage.tf`           | The state bucket, the media bucket, and the rule that makes a project's downloads save as files                                                |
| `zones.tf`             | The three zones, their DNS records (mail refused on all three) and the redirect rules: the two other domains, `www` and the old `/dev/` folder |
| `security.tf`          | Each zone's TLS and HSTS settings, and every bucket's `r2.dev` address switched off                                                            |
| `site.tf`              | The site Workers' domains, markurtz.com and dev.markurtz.com                                                                                   |
| `clients.tf`           | The client Worker's buckets, KV namespaces and routes, for production and dev                                                                  |
| `imports.tf`           | What was in the account before these files, taken over as it was                                                                               |
| `tests/unit/`          | What the files declare, checked with a fake provider; `ts/` holds the plan check's own tests                                                   |
| `tests/e2e/`           | What the live domains answer                                                                                                                   |
| `tests/fixtures/`      | The changes a plan is expected to show                                                                                                         |
| `.mise/`               | OpenTofu's tools and tasks; `lib/` holds the scripts they share and the plan check                                                             |
| `package.json`         | Vitest, for the plan check's tests and the live domains'                                                                                       |
