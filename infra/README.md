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
| `variables.tf` | The account id |
| `storage.tf` | The state bucket |
| `zones.tf` | The markurtz.com zone |
| `clients.tf` | The client Worker's buckets, KV namespaces and routes, for production and dev |
