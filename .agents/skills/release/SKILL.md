---
name: release
description: How releases work and what agents must never do during one. Use when a task mentions versions, tags, the changelog or publishing.
---

<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
-->

# Release

A release is a `vX.Y.Z` tag on `main`, and only maintainers make one:

1. A pull request moves the `[Unreleased]` entries of `CHANGELOG.md` into a `## [X.Y.Z] - YYYY-MM-DD` section, stamps `version` and `date-released` in `CITATION.cff`, and runs `mise run repo:gen`.
1. A maintainer runs the `release-manual` workflow with the version. It checks the section and tags `main`; the tag starts `release.yml`, which publishes the artifacts with SBOMs and attestations after a maintainer approves.

When the repository variable `RELEASE_PR_ENABLED` is `true`, `release-pr.yml` keeps one release pull request (`release: vX.Y.Z`) up to date from the Conventional Commits instead, and merging it tags the release. The `release:rc` label on it cuts a release candidate; `release:skip` on a pull request leaves it out of the changelog.

## What Agents May Do

- When assisting a maintainer before `RELEASE_PR_ENABLED` is on, add entries under `[Unreleased]` in `CHANGELOG.md` for the change (external contributors rely on pull request titles).
- Write pull request titles as Conventional Commits with an optional known scope, because they become the changelog.
- Mark breaking changes with `!` (for example `feat(core)!: drop the old config`) and explain the migration in the description.

## What Agents Never Do

- Create, move or delete tags.
- Publish packages, images or GitHub releases.
- Edit released `CHANGELOG.md` sections or the release pull request by hand.
- Merge any pull request.
