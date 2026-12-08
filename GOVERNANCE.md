<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Governance of markurtz

This page describes how decisions are made for markurtz, the roles people hold, and how someone takes on more responsibility. It is kept as small as the project: it changes when the project grows.

## Model

<!-- >>> hello-agentic:model -->
markurtz has a **lead maintainer**, listed first in [MAINTAINERS.md](MAINTAINERS.md), who has the final say. Day-to-day decisions use lazy consensus once there are two or more maintainers: a proposal stands if no maintainer objects within a week. When maintainers disagree and discussion does not resolve it, the lead decides and records the reasoning in the issue or pull request.
<!-- <<< hello-agentic:model -->

- **Day-to-day changes** are decided in pull requests. A maintainer merges a change once `ci-ok` and `pr | hygiene` pass; with more than one maintainer, another maintainer reviews it first.
- **Larger changes** (new features, breaking changes, new dependencies, or changes to policy files) start as an issue so others can weigh in before code is written.
- **Protected paths** (workflows, release tasks, policy files, licensing and agent configuration, `[protected]` in `.config/agents.toml`) are owned by the lead and admin maintainers in `.github/CODEOWNERS`. A pull request that touches one gets the `needs-human` label and a maintainer's review, whoever wrote it.

## Contributor Ladder

<!-- >>> hello-agentic:ladder -->
| Role | How you get there | What you can do |
| :--- | :---------------- | :-------------- |
| **Contributor** | Open an issue, a review or a pull request, following [CONTRIBUTING.md](.github/CONTRIBUTING.md). | Propose changes, review, help others. |
| **Reviewer** | Several merged pull requests and helpful reviews in an area, then a maintainer's nomination. | Triage issues and review pull requests; once granted repository write access, your approval counts toward merging (triage reviews are advisory). |
| **Maintainer** | Sustained contributions and good judgment as a reviewer, nominated by a maintainer and agreed by the lead. | Merge pull requests, cut releases, manage settings and secrets as listed in [MAINTAINERS.md](MAINTAINERS.md). |

Before anyone is given access to sensitive resources (repository admin, the `release` environment or secrets), the lead reviews their history in the project, and the grant is recorded in [MAINTAINERS.md](MAINTAINERS.md) in a pull request.
<!-- <<< hello-agentic:ladder -->

## Adding, Succession and Removing Maintainers

<!-- >>> hello-agentic:lifecycle -->
- **Adding:** a pull request that adds the person to `.config/community.toml` (and so to MAINTAINERS.md and CODEOWNERS), approved by the lead.
- **Succession:** stepping back as lead or handing off maintainer control happens openly in a pull request updating `.config/community.toml` after a public vetting period for the incoming candidate, never through off-list credential transfers.
- **Stepping down:** a maintainer can step down at any time; their access is removed and they move to the emeritus list.
- **Inactivity:** a maintainer inactive for six months is asked whether they want to continue, and moves to emeritus after a further month without an answer.
- **Returning from emeritus:** a former maintainer can request reinstatement by opening an issue or pull request; after a one-week lazy-consensus wait without objection from the active maintainers, they rejoin `.config/community.toml` with the lead's confirmation.
- **Removal:** for a breach of the [Code of Conduct](.github/CODE_OF_CONDUCT.md) or of this page, the lead can remove a maintainer and their access.

Access to release, secrets and admin is removed the day someone leaves the maintainer list.
<!-- <<< hello-agentic:lifecycle -->

## Security Response

Vulnerability reports follow [SECURITY.md](.github/SECURITY.md). Only maintainers with access to the repository's security advisories see a report before it is published.

## Releases

Releases are cut from `main` by tagging it `vX.Y.Z`. Only maintainers can release: the tag comes from the release workflow, and publishing waits for a maintainer's approval in the `release` environment. [DEVELOPING.md](DEVELOPING.md#releasing) has the steps.

## Changing This Document

<!-- >>> hello-agentic:amendments -->
Changes to this page follow the "larger changes" process above and need the lead's approval. It is reviewed every year, with `.github/SECURITY.md`, `.github/AI_POLICY.md` and `MAINTAINERS.md`, when the yearly review issue opens.
<!-- <<< hello-agentic:amendments -->
