<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/testing

What every project's tests share: the test tags, the fake network, a git identity, temp folders, captured output and the Vitest config each project calls. It imports no other project; its Vitest config reads the repo's coverage targets (`.config/coverage.toml`) with `src/coverage.ts`. It is private to this repository.

```ts
// vitest.config.ts in an app, package or tool
import { packageConfig } from "@markurtz/testing/package-config";

export default packageConfig();
```

```ts
import { tempDir } from "@markurtz/testing/fs";
```

## Development

A change here runs every project's tests, which all use it. Its own tests run in `mise run test --block packages`, at 100% of lines like every package. The site's helpers that need a page stay in `apps/web/tests/helpers/`.

## Files

| File                           | What it holds                                                                                                  |
| :----------------------------- | :------------------------------------------------------------------------------------------------------------- |
| `src/package-config.ts`        | The Vitest config: unit, integration and optional e2e projects, tags, setup and the coverage policy            |
| `src/coverage.ts`              | Each project's coverage bar, read from `.config/coverage.toml`                                                 |
| `src/setup-node.ts`            | The setup every project runs: the fake network (MSW), a git identity and the tag check                         |
| `src/setup-live.ts`            | The setup of end-to-end tests, which reach the real network: a git identity and the tag check, no fake network |
| `src/tags.ts`                  | The intent and cadence tags, and the rule a test's tags follow                                                 |
| `src/fs.ts`                    | Temp folders and repos, git in a folder, a copy of this repo, and the repo's root                              |
| `src/shell.ts`                 | A bash task run as mise runs it, with fake commands                                                            |
| `src/env.ts`, `src/console.ts` | Environment variables and captured output for one test                                                         |
| `src/git-identity.ts`          | The git identity every test's commands use                                                                     |
| `src/repo-root.ts`             | Setup that starts each test file in the repo's root                                                            |
| `tests/`                       | Its own tests                                                                                                  |
