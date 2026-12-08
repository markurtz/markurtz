<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Contributing to markurtz

This guide covers how to get a change into markurtz: finding something to work on, talking to the maintainers, and the path a pull request takes to `main`. The tools and commands are in [DEVELOPING.md](../DEVELOPING.md); what the project is and how to use it is in the [README](../README.md).

## What We Accept

Bug fixes, documentation, tests, reviews and features that fit the project's direction are all welcome. To keep review time for changes that help, we do not accept:

- Large refactors, rewrites or new dependencies that were not agreed in an issue first.
- Pull requests for issues labelled `good first issue` that were written by an AI tool: those issues are kept for people learning the codebase.
- Changes you cannot explain without the tool that wrote them, or that cost more to review than they add (see [AI_POLICY.md](AI_POLICY.md)).
- Formatting-only or typo-only changes across many files, unless an issue asked for them.
- Security reports in public issues or pull requests: see below.

## Code of Conduct and Security

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

> [!IMPORTANT]
> **Never report a security vulnerability in a public issue, discussion or pull request.** Follow the [Security Policy](SECURITY.md) to report it privately.

## Ways to Contribute

- **Report a bug** with the Bug Report form on the [issue tracker](https://github.com/markurtz/markurtz/issues/new/choose).
- **Suggest a feature** with the Feature Request form, describing the problem before the solution.
- **Improve the docs:** fix what is wrong or unclear, or add an example.
- **Review pull requests:** a second pair of eyes on an open pull request helps everyone.
- **Answer questions** in [GitHub Issues](https://github.com/markurtz/markurtz/issues).
- **Write code:** fix a bug or build an agreed feature.

## Find a Task

- Issues labelled [`good first issue`](https://github.com/markurtz/markurtz/issues?q=is%3Aopen+label%3A%22good+first+issue%22) are small and well described, for your first change.
- Issues labelled [`help wanted`](https://github.com/markurtz/markurtz/issues?q=is%3Aopen+label%3A%22help+wanted%22) are agreed and waiting for someone to pick them up.
- Comment on the issue before you start, so two people do not do the same work. For anything over about 100 lines, wait for a maintainer to agree the approach.

## Talk to Us

Ask in [GitHub Issues](https://github.com/markurtz/markurtz/issues) or on the issue you are working on. [SUPPORT.md](SUPPORT.md) lists every channel.

<!-- >>> hello-agentic:response -->
A maintainer gives every new issue and pull request a first response within **7 days**: an answer, a label or a question. If 7 days pass with no reply, comment again to bump it; nothing is lost by asking.
<!-- <<< hello-agentic:response -->

## Get Set Up

Install [mise](https://mise.jdx.dev), then from a clone of the repository:

```bash
mise trust && mise run setup
mise run check
```

`mise run setup` installs every pinned tool and the git hooks, and `mise run check` is the gate a pull request must pass. [DEVELOPING.md](../DEVELOPING.md) covers the dev container, every verb and the tests.

## Make the Change

1. Fork the repository and create a branch from `main`, such as `feat/config-loader`.
1. Make the change, following [AGENTS.md](../AGENTS.md): its standards apply to people and agents alike.
1. Add or update tests for every change in behavior, and update the docs that describe it.
1. Run `mise run check` before you push. The git hooks run the fast subset on each commit.
1. Do not edit `CHANGELOG.md`: release notes are built from pull request titles and maintained at release time.

Pull requests are squash merged, so the **pull request title** becomes the commit on `main`, the changelog entry and the input to the next version number. It must be a [Conventional Commit](https://www.conventionalcommits.org/) (with an optional known scope, encouraged for block changes, such as `feat(core): add config loader` or `fix(docs): correct install command`). The type picks the changelog section: `feat` is Added, `fix` is Fixed, `deprecate` is Deprecated, and a `!` after the scope (`feat(core)!: drop Python 3.10`) marks a breaking change, which also needs a `## Migration` note in the pull request description.

<!-- >>> hello-agentic:scopes -->
Known scopes: `core`, `oci`, `node`, `web`, `deps`, `ci`, `docs`, `release`.
<!-- <<< hello-agentic:scopes -->

Stacked pull requests are welcome but optional: split a large change into a chain of small pull requests, each based on the one before, with the [`gh stack`](https://github.com/github/gh-stack) extension or by hand. CI runs on each one as usual, and they merge in order.

## Sign Off Your Commits

Every commit carries a `Signed-off-by:` line certifying the [Developer Certificate of Origin](https://developercertificate.org/) (DCO): that you wrote the change, or otherwise have the right to submit it under the project's license. A check in the pull request pipeline verifies it.

```bash
git commit -s -m "feat(core): add config loader"
```

To add a missing sign-off, run `git rebase --signoff main` and force-push your branch. Only a person signs off: an AI agent never adds `Signed-off-by:`, and AI-assisted commits still carry a human `Signed-off-by:` alongside an `Assisted-by: <Tool>:<model-id>` trailer (see [AI_POLICY.md](AI_POLICY.md)).

## The Pull Request Lifecycle

Open the pull request against `main` and fill in the template: what changed and why, the issue it closes (`Closes #42`), and any use of AI.

<!-- >>> hello-agentic:lifecycle -->
1. **Draft:** open the pull request as a draft while you work; CI runs on every push.
1. **Checks:** mark it ready once `ci-ok` and `pr | hygiene` pass.
1. **Review:** a maintainer reviews it; the owners in `.github/CODEOWNERS` are asked automatically.
1. **Merge:** a maintainer squash merges it, so the title becomes the commit on `main`.
1. **Stale:** an issue with no activity for 365 days is marked `stale` (never auto-closed) unless someone comments; confirmed bugs, security reports, `help wanted` and `good first issue` never go stale. A pull request labelled `waiting-on-author` is marked stale after 60 days without activity and closes 14 days later; other pull requests never go stale. A maintainer can add `pinned` to keep either open.
<!-- <<< hello-agentic:lifecycle -->

## License of Contributions

Contributions are accepted under the project's [Apache 2.0 License](../LICENSE), the same license the project is distributed under (inbound equals outbound). New files carry the two-line SPDX header used throughout the repository, or an entry in [REUSE.toml](../REUSE.toml) when the format cannot hold comments; `mise run lint` checks this with [reuse](https://reuse.software).
