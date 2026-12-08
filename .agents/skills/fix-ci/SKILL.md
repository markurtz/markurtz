---
name: fix-ci
description: Diagnose and fix a failing CI job by reproducing it locally with the same mise task. Use when a pull request check or a ci-failure issue is red.
---

<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
-->

# Fix CI

1. **Find the failing job.** The `ci-ok` (or `pr | hygiene`) check fails when any job fails; open the first failing job, not `ci-ok`.
1. **Read the log from the first error.** Later errors are often consequences of the first one.
1. **Reproduce locally.** Every CI step is a mise task. Run the same task: for example `mise run core:lint` for `quality | core`.
1. **Fix the cause**, then run `mise run check` and the task that failed.
1. **Explain** in the pull request or the `ci-failure` issue what failed, why, and what you changed.

## Flaky Tests

A test that fails without a code change is flaky. Do not add retries or skip it. Open or update an issue with the failing run's link and the test name, and fix the race or the hidden dependency.

## Never

- Re-run a job until it passes and call it fixed.
- Push an empty commit, or close and reopen a pull request, to restart CI.
- Change workflow files to make a check pass; workflows are protected paths that need a maintainer.
