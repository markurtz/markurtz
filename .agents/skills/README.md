<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
-->

# Writing Skills

A skill is a task guide an agent loads when its description fits the work: one folder here per skill, with a `SKILL.md` and anything it points to. Every provider reads this folder (Claude through `.claude/skills`, a link `mise run agents:gen` keeps, or the in-repo plugin). The format is [agentskills.io](https://agentskills.io/specification).

## The Folder

```text
.agents/skills/<name>/
├── SKILL.md          front matter and the steps
└── reference.md      optional: detail the steps link to, loaded only when needed
```

## Front Matter

```yaml
---
name: <name>
description: What the skill does and when to use it, in one or two sentences.
---
```

- `name` is the folder name: lowercase letters, digits and dashes.
- `description` is at most 1024 characters. It is all an agent sees before it picks the skill, so say when to use it ("Use when ...").
- Any other agentskills.io field is allowed, such as `license`, `compatibility`, `metadata` or `allowed-tools`. A provider that does not know a field ignores it.
- Block-specific skills may also declare Claude Code's `paths:` list extension to scope activation to matching paths (`agnix` validates it and other harnesses ignore unknown fields; strict `skills-ref` flags non-standard keys).

`mise run agents:verify` checks the name and description (and runs `agnix` when installed on `PATH`); the `agent-ready` workflow enforces all `agnix` rules in CI.

## The Body

- Start with the steps, as commands: `mise run <task>`, never the raw tool behind it.
- Keep it short; move long reference material to a file next to `SKILL.md` and link it.
- Say what done looks like, usually `mise run check` passing.
- Write for any agent: no provider-specific tools or slash commands.

## After You Add or Change One

Run `mise run agents:gen`: AGENTS.md and the docs list every skill with its description. Changes here go to a maintainer's review (`[protected] review` in `.config/agents.toml`).
