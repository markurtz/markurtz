<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Template drift

The repo is a hello-agentic render (web, astro, oci) that 0.1.0 changed freely (plan N-104). This
list names every part built by hand or changed from the render, so a later migration onto a newer
hello-agentic can carry each one across or drop it once the generator offers the same thing (N-005).

## Built ahead of the generator

| Part | Where | Why |
| --- | --- | --- |
| TypeScript API (Hono) | `apps/api/`, `api:*` tasks in `.config/mise/config.toml` | hello-agentic renders no TypeScript API yet (N-113) |
| API image | `Dockerfile`, `.dockerignore`, `.config/cst.yaml` | The rendered image held the web app; this one holds the bundled API only (N-109, N-110) |
| Deploy workflow | `.github/workflows/deploy.yml`, called from `main.yml` | The web block's Pages deploy needs the docs block; this site has no docs site (N-120) |
| API deploy task | `api:deploy` | Cloud Run with Workload Identity Federation (N-091) |
| Site tasks | `tokens`, `content:check-held`, `media` | The site's own tools (N-053, N-052, N-129) |
| Response headers | `config/headers.ts` | Pages cannot send headers (N-117) |

## Changed from the render

| Part | Change |
| --- | --- |
| `web:build`, `web:test-e2e` | Default `WEB_BASE_PATH=/markurtz/`; `SITE_LAUNCH=1` runs the held-fact check in launch mode |
| `gen` | Also checks `tokens.css` and the README's site blocks |
| `types`, `test-unit`, `build` | Also fan out to the `api:` tasks |
| `ci.yml` | Runs `api:types`, `api:test-unit` and `api:build` beside the web jobs |
| `.config/blocks.toml` | The web block's paths include `content/`, `design/`, `scripts/`, `config/` and `apps/api/`; Pages and Cloud Run settings are listed as secrets |
| `REUSE.toml`, `LICENSES/` | Writing, photos and art are `LicenseRef-AllRightsReserved` (N-030) |
| `.gitattributes`, `.config/rumdl.toml`, `.config/typos.toml` | The vendored art runtime skips the checks; the ACLC plans skip markdown lint; proper names are known words |
| `astro.config.mjs` | `out/` output, trailing slashes, no inlined styles or assets, so the CSP needs no `unsafe-inline` for scripts |
| `examples/` | The template's examples are removed; an empty manifest keeps the example verbs running (N-038) |

## Known template issues

- `NOTICE` still holds the template's unrendered `{{project_name}}`, `{{year}}` and `{{organization}}`
  placeholders. The repo's rules leave `NOTICE` to Mark, and the README's citation block has no year
  until it is filled.
