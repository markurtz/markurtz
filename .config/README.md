<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# .config

Each tool's configuration, read by the mise tasks. The tasks themselves are in [mise/](mise/README.md).

| File | Tool | Run by |
| :--- | :--- | :----- |
| `gitleaks.toml` | [gitleaks](https://github.com/gitleaks/gitleaks): secrets | `scan` (repo:scan), the commit hook |
| `jactionlint.yaml` | [jactionlint](https://github.com/jdx/jactionlint): workflows | `lint` (repo:lint) |
| `lychee.toml` | [lychee](https://lychee.cli.rs): links | `lint` (internal), `test --int` (external at `--weekly`) |
| `osv-scanner.toml` | [osv-scanner](https://google.github.io/osv-scanner/): vulnerabilities | `scan` (repo:scan) |
| `oxfmtrc.json` | [oxfmt](https://oxc.rs/docs/guide/usage/formatter): JSON, JS, TS, CSS, Astro | `format` (node:format) |
| `oxlintrc.json` | [oxlint](https://oxc.rs/docs/guide/usage/linter): JS, TS, Astro | `lint` (node:lint) |
| `rumdl.toml` | [rumdl](https://rumdl.dev): Markdown | `format`, `lint` (repo) |
| `tombi.toml` | [tombi](https://tombi-toml.github.io/tombi/): TOML | `format`, `lint` (repo) |
| `typos.toml` | [typos](https://github.com/crate-ci/typos): spelling | `lint` (repo:lint) |
| `yamlfmt.yaml` | [yamlfmt](https://github.com/google/yamlfmt): YAML | `format` (repo:format) |
| `yamllint.yaml` | [yamllint](https://yamllint.readthedocs.io/): YAML | `lint` (repo:lint) |
| `zizmor.yml` | [zizmor](https://docs.zizmor.sh/): workflow security | `scan` (repo:scan) |

`mise run lint` fails when a file here is missing from this table.
