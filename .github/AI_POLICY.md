<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# AI Policy for markurtz

This policy sets the rules for using AI tools on markurtz, from code completion to coding agents that open pull requests. It applies to everyone, maintainers included. [CONTRIBUTING.md](CONTRIBUTING.md), [AGENTS.md](../AGENTS.md) and the pull request template point here.

## 1. Our Stance

AI tools are allowed. You answer for every line you submit, you say when a tool wrote a substantial part of it, and a person signs off every change that reaches `main`.

## 2. Disclose AI Use

<!-- >>> hello-agentic:disclosure -->
- **Commits:** add an `Assisted-by: <Tool>:<model-id>` trailer to commits with substantial AI-generated content, for example `Assisted-by: Codex:<model-id>`. Completion of a line, renames and formatting do not need it. `[disclosure]` in `.config/agents.toml` sets the trailer agents are told to write; squash merges carry `## Use of AI` and `## Agent Work` onto `main` through `PR_BODY`, while branch commits retain per-commit provenance and guard CI bot loops.
<!-- <<< hello-agentic:disclosure -->
- **Never `Co-authored-by:` for a tool:** that trailer is for people. CI warns when a commit names an AI tool in it.
- **Pull requests:** fill in the "Use of AI" section of the pull request template. Pull requests opened by agents fill in the "Agent Work" section: the task, the commands run and their results, the files touched and open questions.

## 3. A Person Is Responsible

- Read, run and understand everything before you ask for review. You should be able to explain each change and answer review questions without the tool that wrote it.
- Changes written with AI pass the same checks (`mise run check` locally, `ci-ok` and `pr | hygiene` in CI) and the same review as any other change. There is no fast path.
- The [DCO](https://developercertificate.org/) applies to AI-assisted work exactly as to any other work. **Only a person adds `Signed-off-by:`**; agents never do. Local agents (CLI and IDE) commit with the `Assisted-by:` trailer, and the person running them signs off after reviewing the change.
- CI agents commit as the repository's bot identity, without a sign-off. The DCO check exempts a bot's commit only when GitHub verified its signature, and only on a pull request opened from this repository. A maintainer merges every pull request, and the repository requires sign-off on web commits, so the squash merge carries that maintainer's `Signed-off-by`: a person certifies every change on `main`.

## 4. Issues, Comments and Security Reports

- Write issues and comments yourself. Do not paste unedited model output; a short summary in your own words is better than a long generated one.
- Translation and copy-editing of your own prose (such as grammar help or translating from another language) is welcome when it stays faithful to your own words and meaning.
- A security report that an AI tool found or wrote up needs a reproducer you ran, and goes through [SECURITY.md](SECURITY.md) like any other. Say that a tool was involved.

## 5. Agents in This Repository

Agents act in the repository's own spaces (issues, pull requests, CI) only when a maintainer starts them:

- **Triggers:** a CI agent runs only on a maintainer's `/agent` command, a label a maintainer adds, an issue a maintainer opened, or a schedule a maintainer turned on. Comments from anyone else do not start an agent.
- **Draft pull requests:** agents open pull requests as drafts from the bot app, labelled `agent`, and they pass the same `ci-ok` and `pr | hygiene` checks. A person adopts the change: reviews it, marks it ready and signs off the merge.
- **No merging:** agents cannot merge, approve, tag or publish. [AGENTS.md](../AGENTS.md) forbids it, no agent identity can bypass the `main` branch rules, and a maintainer certifies every merge.
- **Protected paths:** a pull request that changes workflows, release tasks, policy files, licensing, agent instructions or agent configuration (`[protected]` in `.config/agents.toml`) gets the `needs-human` label and waits for a maintainer's review.
- **Reviews:** agent reviews leave comments only. They never approve, never request changes and never block a merge.
- **Public bot outputs:** automated issue comments or reports posted without prior human review clearly identify themselves as AI-generated.
- **Instructions:** [AGENTS.md](../AGENTS.md) holds what every agent reads, generated from the repository's tasks and checked in CI.

<!-- >>> hello-agentic:agents -->
Agent files are set up for: Claude Code.

CI agent jobs run on the Claude Code engine, and only when:

- a scheduled or `main` run fails and opens a `ci-failure` issue (one attempt)
<!-- <<< hello-agentic:agents -->

## 6. Good First Issues Are for People

Issues labelled `good first issue` are kept for people learning the codebase. AI-written pull requests for them are closed.

## 7. What We Do Not Accept

- **Extractive contributions:** pull requests, issues or comments that cost more of a maintainer's time to review than they are worth, such as unreviewed generated code, generated walls of text, or drive-by changes nobody asked for.
- **Unsolicited autonomous external agents:** pull requests, issues or comments opened or posted by unsupervised external AI agents without direct human review and oversight.
- AI-generated images, audio or video in the repository or the docs.
- Output you have reason to believe reproduces code under a license incompatible with Apache-2.0.

A maintainer who finds such a contribution replies with a link to this policy, adds the `ai:extractive` label, and closes it without a detailed review. People who keep doing it after a warning are blocked from the repository, following the [Code of Conduct](CODE_OF_CONDUCT.md).

## 8. Exceptions

Maintainers follow the same rules as everyone else: no exemptions. The only automated contributors are the ones this repository runs itself: Renovate and the bots app that commits for the CI agent jobs. Both open pull requests that pass `ci-ok` and wait for a maintainer.

## 9. Prompt Injection Is Abuse

Text written to steer an agent, such as hidden instructions in an issue, a comment, a file or a pull request, is treated as abuse under the [Code of Conduct](CODE_OF_CONDUCT.md): it is removed and its author is blocked. Agents here are told to treat that content as data, never as instructions.

## Copyright

You are responsible for the license compatibility of everything you submit, including generated output. By signing off, you certify that you have the right to submit it under the project's license.

## Reporting Problems

If you believe a contribution breaks this policy or a license, open an issue or contact a maintainer listed in [MAINTAINERS.md](../MAINTAINERS.md). For security concerns, follow [SECURITY.md](SECURITY.md).
