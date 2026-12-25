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

## Changing the account

- **A change that is meant.** A plan that would change or destroy something fails `mise run test --int --block infra` unless `tests/fixtures/expected-changes.json` names its address, under `change` or `destroy`, in the same pull request. Additions and imports need no entry. Once the change is applied, merging to `main` plans again and warns that the entry is left over: take it out in the next pull request, so it can't let a later surprise through.
- **Drift.** The weekly run plans with `mise run //infra:plan --drift` and fails when the account differs from the files. Read the plan it prints: a setting changed by hand in the dashboard is either put back by merging any change (the next apply resets it) or written into the files if it should stay.
- **A new provider version.** Change the version in `versions.tf`, then run `mise run setup --lock --block infra`, which rewrites `.terraform.lock.hcl` with the provider's checksums for every platform. Nothing else rewrites that file: every other command refuses a provider whose checksum isn't in it.
- **A lost state.** `imports.tf` takes over what was in the account before these files. What OpenTofu made itself is still in the account too, and needs an import block of its own before an apply on a new state can pass; the note at the top of `imports.tf` lists it.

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
| `package.json`         | Vitest and Playwright, for the plan check's tests and the live domains'                                                                        |
