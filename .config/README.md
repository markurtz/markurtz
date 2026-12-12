<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# .config

Each tool's configuration, read by the mise tasks in [.mise/](../.mise/README.md). `mise run format` keeps the table below in step with the files: it adds a row for each new file, fills in which tasks read it, and writes `TODO` where only a person can say what the tool is; `mise run lint` fails until the TODO is filled in.

<!-- table:config -->

| File | Tool | Read by |
| :--- | :--- | :--- |
| `coverage.toml` | [Vitest](https://vitest.dev) coverage: the fixed bar, or a ratchet | `api:test`, `media:test`, `repo:test`, `web:test` |
| `gitleaks.toml` | [gitleaks](https://github.com/gitleaks/gitleaks): secrets | `repo:scan`, the commit hook |
| `jactionlint.yaml` | [jactionlint](https://github.com/jdx/jactionlint): workflows | `repo:lint` |
| `lychee.toml` | [lychee](https://lychee.cli.rs): links | `repo:lint`, `repo:test` |
| `osv-scanner.toml` | [osv-scanner](https://google.github.io/osv-scanner/): vulnerabilities | `repo:scan` |
| `oxfmtrc.json` | [oxfmt](https://oxc.rs/docs/guide/usage/formatter): JSON, JS, TS, CSS, Astro | `node:format`, `repo:format` |
| `oxlintrc.json` | [oxlint](https://oxc.rs/docs/guide/usage/linter): JS, TS, Astro | `node:lint` |
| `rumdl.toml` | [rumdl](https://rumdl.dev): Markdown | `repo:format`, `repo:lint` |
| `tflint.hcl` | The OpenTofu lint rules | `infra:lint` |
| `tombi.toml` | [tombi](https://tombi-toml.github.io/tombi/): TOML | `repo:format`, `repo:lint` (tombi finds it itself) |
| `typos.toml` | [typos](https://github.com/crate-ci/typos): spelling | `repo:lint` |
| `yamlfmt.yaml` | [yamlfmt](https://github.com/google/yamlfmt): YAML | `repo:format` |
| `yamllint.yaml` | [yamllint](https://yamllint.readthedocs.io/): YAML | `repo:lint` |
| `zizmor.yml` | [zizmor](https://docs.zizmor.sh/): workflow security | `repo:scan` |

<!-- /table -->

## act/

`act/` holds what [act](https://nektosact.com) needs to run the workflows locally for `repo:test --int`: `actrc` (the runner image, pinned by digest, for both GitHub runners, and offline action fetching), and `vars.env` and `secrets.env` with fake values only. Real secrets never go to act. [tests/README.md](../tests/README.md#testing-workflows) says what the act runs check.
