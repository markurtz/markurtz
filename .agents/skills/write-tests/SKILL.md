---
name: write-tests
description: Add or change tests in the right tier, folder and pathway. Use whenever you change behavior.
---

<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
-->

# Write Tests

## Tiers

| Tier | Verb | What belongs there |
| :--- | :--- | :----------------- |
| Unit | `mise run test-unit` | One module or function in isolation; no network, no services, fast |
| Integration | `mise run test-int` | Several modules together, real files, local services; link checks |
| End-to-end | `mise run test-e2e` | Built artifacts, the CLI, runnable examples |

Each block keeps its tests where its community expects them; `.config/blocks.toml` lists the enabled blocks and their folders.

## Pathways

Tag every test with one intent pathway:

- `smoke`: critical-path sanity on essential flows (must always work on every PR: unit, integration, and end-to-end).
- `sanity`: core behavior, contracts, and expected edge cases (unit and integration run on every PR; smoke+sanity end-to-end tests run on `main`).
- `regression`: exhaustive edge cases, bug-fix guards, and deep permutations (non-deferred unit and integration run on `main`, full run on `nightly`, plus `on_weekly` on `weekly`).

## Cadence and override markers

Untagged tests default to `sanity`-level frequency. Add one optional cadence override marker only when a test needs to promote or defer independently of its pathway:

| Marker | Runs on |
| :--- | :--- |
| `on_pr` | `pr`, `main`, `nightly`, `weekly` |
| `on_main` | `main`, `nightly`, `weekly` |
| `on_nightly` | `nightly`, `weekly` |
| `on_weekly` | `weekly` only |

Test verbs read `TEST_CADENCE` (`pr`, `main`, `nightly`, `weekly`, `all` or unset) across Python (`pytest -m`), Rust (`nextest -E`), Vitest (`-t`), and Playwright (`--grep`). Setting an explicit `-m smoke` argument overrides `TEST_CADENCE` locally.

## Rules

- A bug fix comes with a test that fails before the fix and passes after it, tagged `regression`.
- Prefer one test class per unit under test, with a one-line docstring per test.
- Zero global retries in unit and integration suites (`nextest` `retries = 0`, `pytest` per-test opt-in `@pytest.mark.flaky(reruns=2)` only). Only Playwright E2E retries once in CI (`retries: 1`) for browser flake isolation.
- Never delete or skip a failing test to get green. Fix flaky tests or isolate them cleanly while an issue tracks the root cause.
