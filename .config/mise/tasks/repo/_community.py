# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
"""
The community files: GOVERNANCE.md, MAINTAINERS.md and the data-backed regions of the policies.

``mise run repo:gen`` calls :func:`files` to rewrite each region between
``<!-- >>> hello-agentic:<name> -->`` and ``<!-- <<< hello-agentic:<name> -->`` in
CODE_OF_CONDUCT.md, CONTRIBUTING.md, SECURITY.md, AI_POLICY.md, GOVERNANCE.md
and MAINTAINERS.md,
and :func:`block_owners`, :func:`admin_owners` and :func:`release_reviewers` for
CODEOWNERS and ``.github/settings.toml``. The prose outside the markers belongs
to the project and is never touched.

Inputs, read at run time so the files follow the repo as it changes:

- ``.config/community.toml``: governance model, maintainers, response and
  security timelines, the conduct and security contacts, and the policy review
  year or date.
- ``.config/agents.toml``: the project name, providers, the CI engine and the
  intake channels.
- ``.config/blocks.toml``: the block names, which are the PR title scopes.
- ``.github/workflows/maintenance.yml``: the stale bot's day counts.

Standard library only, so it runs before ``mise run setup``.
"""

from __future__ import annotations

import datetime as dt
import re
import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Any

from _readme import splice

__all__ = [
    "ACCESS",
    "EXTRA_SCOPES",
    "FILES",
    "GOVERNANCE_MODELS",
    "MAX_RELEASE_REVIEWERS",
    "Community",
    "admin_owners",
    "block_owners",
    "files",
    "load",
    "profile_url",
    "release_reviewers",
    "render",
    "reviewed_date",
    "validate",
]

EXTRA_SCOPES: Annotated[
    tuple[str, ...],
    "PR title scopes beyond the block names.",
] = ("deps", "ci", "docs", "release")
GOVERNANCE_MODELS: Annotated[
    frozenset[str],
    "Supported decision models in .config/community.toml.",
] = frozenset({"single", "council"})
MAX_RELEASE_REVIEWERS: Annotated[
    int,
    "Maximum deployment environment reviewers allowed by GitHub.",
] = 6
FILES: Annotated[
    tuple[str, ...],
    "The files with generated regions, in the order repo:gen reports them.",
] = (
    ".github/CODE_OF_CONDUCT.md",
    ".github/CONTRIBUTING.md",
    ".github/SECURITY.md",
    ".github/AI_POLICY.md",
    "GOVERNANCE.md",
    "MAINTAINERS.md",
)
ACCESS: Annotated[
    dict[str, str],
    "The sensitive resources a maintainer can hold, and what each covers.",
] = {
    "admin": "repository admin: settings, rulesets and environments",
    "release": "approves the `release` environment, which publishes packages",
    "secrets": "manages the environment secrets in .github/SECRETS.md",
}
PROVIDERS: Annotated[
    dict[str, str],
    "Display names of the agent providers.",
] = {
    "antigravity": "Antigravity",
    "claude": "Claude Code",
    "codex": "Codex",
    "copilot": "GitHub Copilot",
    "cursor": "Cursor",
    "gemini": "Gemini CLI",
}
CI_CHANNELS: Annotated[
    dict[str, str],
    "CI intake channels and the maintainer action that starts each one.",
] = {
    "mention": "a maintainer comments `/agent <request>` on an issue or pull request",
    "label": "a maintainer adds the `agent:ready` label to an issue",
    "ci_failure": "a scheduled or `main` run fails and opens a `ci-failure` issue (one attempt)",
    "changelog": "a release pull request (`release/next`) opens or updates, or a maintainer adds `agent:changelog`",
    "bot_prs": "a bot pull request the maintainers set up (Renovate or Dependabot: dependencies, mise pins, template updates) fails `ci-ok` (one attempt)",
    "docs_sync": "a weekly schedule checks recent commits and opens one draft docs PR when docs drift",
    "triage": "a daily schedule a maintainer turned on: labels new issues, never closes or merges",
    "health_report": "a weekly schedule a maintainer turned on: opens one report issue",
}


@dataclass(frozen=True)
class Community:
    """Everything the community regions are built from."""

    name: str
    repo: str
    config: dict[str, Any]
    agents: dict[str, Any]
    blocks: dict[str, Any]
    stale: dict[str, int]

    @property
    def governance(self) -> str:
        """The governance model: ``single`` or ``council``."""
        return str(self.config.get("governance", "single")).strip() or "single"

    @property
    def maintainers(self) -> list[dict[str, Any]]:
        """The maintainers, lead first."""
        return list(self.config.get("maintainers", []))

    @property
    def lead(self) -> str:
        """The lead's GitHub handle, or an empty string."""
        return (
            str(self.maintainers[0].get("github", "")).strip().lstrip("@")
            if self.maintainers
            else ""
        )

    @property
    def security(self) -> dict[str, Any]:
        """The ``[security]`` table."""
        return dict(self.config.get("security", {}))

    @property
    def conduct(self) -> dict[str, Any]:
        """The ``[conduct]`` table."""
        return dict(self.config.get("conduct", {}))


def load(root: Path) -> Community:
    """
    Read the files the regions are built from.

    :param root: The repository root.
    :returns: The community data.
    """
    agents = _toml(root / ".config/agents.toml")
    project = _toml(root / ".config/readme.toml").get("project", {})
    stale = _stale_days(root / ".github/workflows/maintenance.yml")
    return Community(
        name=project.get("name", root.name),
        repo=project.get("repo", ""),
        config=_toml(root / ".config/community.toml"),
        agents=agents,
        blocks=_toml(root / ".config/blocks.toml"),
        stale=stale,
    )


def validate(community: Community) -> None:
    """
    Verify ``.config/community.toml`` values before generating derived files.

    :param community: The community data.
    :raises ValueError: When governance, handles, areas, access, reviewed date,
        or release reviewer count is invalid.
    """
    if community.governance not in GOVERNANCE_MODELS:
        allowed = ", ".join(sorted(GOVERNANCE_MODELS))
        raise ValueError(
            f".config/community.toml: unknown governance {community.governance!r}"
            f" (expected one of {allowed})"
        )
    if "maintainers" in community.config and not community.maintainers:
        raise ValueError(".config/community.toml: list at least one maintainer")
    seen: set[str] = set()
    known_blocks = set(community.blocks)
    for index, entry in enumerate(community.maintainers, 1):
        _validate_maintainer(entry, index, seen, known_blocks)
    reviewers = release_reviewers(community)
    if len(reviewers) > MAX_RELEASE_REVIEWERS:
        raise ValueError(
            f".config/community.toml: at most {MAX_RELEASE_REVIEWERS} maintainers"
            f" may hold release access (got {len(reviewers)})"
        )
    raw_reviewed = str(community.security.get("reviewed", "")).strip()
    if raw_reviewed and not re.fullmatch(r"[0-9]{4}", raw_reviewed):
        try:
            dt.date.fromisoformat(raw_reviewed)
        except ValueError as error:
            raise ValueError(
                f".config/community.toml: [security] reviewed {raw_reviewed!r}"
                " must be a year (YYYY) or ISO date (YYYY-MM-DD)"
            ) from error


def _validate_maintainer(
    entry: dict[str, Any], index: int, seen: set[str], known_blocks: set[str]
) -> None:
    """Validate one maintainer row from ``.config/community.toml``."""
    handle = str(entry.get("github", "")).strip().lstrip("@")
    if not handle:
        raise ValueError(
            f".config/community.toml: maintainer {index} needs a github handle"
        )
    lowered = handle.lower()
    if lowered in seen:
        raise ValueError(
            f".config/community.toml: duplicate maintainer github handle {handle!r}"
        )
    seen.add(lowered)
    areas = entry.get("areas", [])
    if (
        not isinstance(areas, list)
        or not areas
        or not all(isinstance(item, str) and item.strip() for item in areas)
    ):
        raise ValueError(
            f".config/community.toml: maintainer {handle!r} areas must be a non-empty list"
        )
    if known_blocks:
        bad_areas = [a for a in areas if a != "all" and a not in known_blocks]
        if bad_areas:
            raise ValueError(
                f".config/community.toml: maintainer {handle!r} has unknown areas {bad_areas!r}"
            )
    access = entry.get("access", [])
    if not isinstance(access, list) or not all(isinstance(i, str) for i in access):
        raise ValueError(
            f".config/community.toml: maintainer {handle!r} access must be a list of strings"
        )
    bad_access = [item for item in access if item not in ACCESS]
    if bad_access:
        allowed = ", ".join(sorted(ACCESS))
        raise ValueError(
            f".config/community.toml: maintainer {handle!r} has unknown access"
            f" {bad_access!r} (expected {allowed})"
        )


def files(root: Path) -> dict[str, str]:
    """
    Splice the regions into each community file the repo has.

    :param root: The repository root.
    :returns: Path to new text; empty when ``.config/community.toml`` is missing.
    """
    if not (root / ".config/community.toml").is_file():
        return {}
    community = load(root)
    validate(community)
    out: dict[str, str] = {}
    for path, regions in render(community).items():
        target = root / path
        if target.is_file():
            out[path] = splice(
                target.read_text(encoding="utf-8"), regions, filename=path
            )
    return out


def render(community: Community) -> dict[str, dict[str, str]]:
    """
    Build every region body.

    :param community: The community data.
    :returns: File path to region name to body.
    """
    return {
        ".github/CODE_OF_CONDUCT.md": {
            "conduct": conduct(community),
        },
        ".github/CONTRIBUTING.md": {
            "response": response(community),
            "scopes": scopes(community),
            "lifecycle": lifecycle(community),
        },
        ".github/SECURITY.md": {
            "versions": versions(),
            "reporting": reporting(community),
            "timeline": timeline(community),
            "owner": owner(community),
        },
        ".github/AI_POLICY.md": {
            "disclosure": disclosure(community),
            "agents": agents(community),
        },
        "GOVERNANCE.md": {
            "model": governance_model(community),
            "ladder": governance_ladder(community),
            "lifecycle": governance_lifecycle(community),
            "amendments": governance_amendments(community),
        },
        "MAINTAINERS.md": {
            "maintainers": maintainers_table(community),
            "emeritus": emeritus_table(community),
        },
    }


def block_owners(community: Community, block: str) -> list[str]:
    """
    List the CODEOWNERS owners of a block: the lead and every maintainer of it.

    :param community: The community data.
    :param block: The block name.
    :returns: ``@handle`` entries, lead first, without duplicates.
    """
    handles = [community.lead] if community.lead else []
    handles += [
        str(entry["github"]).strip().lstrip("@")
        for entry in community.maintainers
        if block in entry.get("areas", []) or "all" in entry.get("areas", [])
    ]
    return [f"@{handle}" for handle in dict.fromkeys(h for h in handles if h)]


def admin_owners(community: Community) -> list[str]:
    """
    List CODEOWNERS owners for protected paths: lead and every ``admin`` maintainer.

    :param community: The community data.
    :returns: ``@handle`` entries, lead first, without duplicates.
    """
    handles = [community.lead] if community.lead else []
    handles += [
        str(entry["github"]).strip().lstrip("@")
        for entry in community.maintainers
        if "admin" in entry.get("access", [])
    ]
    return [f"@{handle}" for handle in dict.fromkeys(h for h in handles if h)]


def release_reviewers(community: Community) -> list[str]:
    """
    List GitHub logins/team slugs for ``[environments.release] reviewers``.

    :param community: The community data.
    :returns: Handles of maintainers holding ``release`` access, falling back to
        the lead maintainer, without duplicates.
    """
    reviewers = [
        str(entry["github"]).strip().lstrip("@")
        for entry in community.maintainers
        if "release" in entry.get("access", [])
    ]
    handles = [h for h in dict.fromkeys(reviewers) if h]
    if not handles and community.lead:
        return [community.lead]
    return handles


# ------------------------------------------------------------------ CONTRIBUTING


def response(community: Community) -> str:
    """
    Build the first-response promise.

    :param community: The community data.
    :returns: Markdown.
    """
    days = int(community.config.get("response_days", 7))
    return (
        f"A maintainer gives every new issue and pull request a first response within "
        f"**{days} days**: an answer, a label or a question. If {days} days pass with "
        "no reply, comment again to bump it; nothing is lost by asking."
    )


def scopes(community: Community) -> str:
    """
    Build the list of PR title scopes.

    :param community: The community data.
    :returns: Markdown.
    """
    names = dict.fromkeys([*community.blocks, *EXTRA_SCOPES])
    return "Known scopes: " + ", ".join(f"`{name}`" for name in names) + "."


def lifecycle(community: Community) -> str:
    """
    Build the pull request lifecycle, with the stale bot's numbers.

    :param community: The community data.
    :returns: Markdown.
    """
    return "\n".join(
        (
            "1. **Draft:** open the pull request as a draft while you work; CI runs on every push.",
            "1. **Checks:** mark it ready once `ci-ok` and `pr | hygiene` pass.",
            "1. **Review:** a maintainer reviews it; the owners in `.github/CODEOWNERS` are asked automatically.",
            "1. **Merge:** a maintainer squash merges it, so the title becomes the commit on `main`.",
            (
                f"1. **Stale:** an issue with no activity for {community.stale['issue-stale']} days is marked "
                + (
                    "`stale` (never auto-closed) unless someone comments; "
                    if community.stale["issue-close"] < 0
                    else (
                        f"`stale` and closes {community.stale['issue-close']} "
                        "days later unless someone comments; "
                    )
                )
                + "confirmed bugs, security reports, `help wanted` and `good first issue` never go stale. "
                + f"A pull request labelled `waiting-on-author` is marked stale after {community.stale['pr-stale']} "
                + f"days without activity and closes {community.stale['pr-close']} days later; other pull requests "
                + "never go stale. A maintainer can add `pinned` to keep either open."
            ),
        )
    )


# ------------------------------------------------------------------ SECURITY


def versions() -> str:
    """
    Build the supported-versions table and when a version stops getting fixes.

    :returns: Markdown.
    """
    return "\n".join(
        (
            "| Version | Supported |",
            "| :------ | :-------- |",
            "| Latest minor release (`X.Y.*`) | :white_check_mark: |",
            "| Previous minor release, from 1.0 on | :white_check_mark: security fixes only |",
            "| Anything older | :x: |",
            "",
            (
                "Before 1.0, only the latest minor release gets fixes. From 1.0 on, the previous "
                "minor release also gets security fixes until the next minor release after it "
                "ships. Fixes land on `main` and ship as a patch release."
            ),
        )
    )


def reporting(community: Community) -> str:
    """
    Build the reporting channels: private vulnerability reporting, then the mailbox.

    :param community: The community data.
    :returns: Markdown.
    """
    advisories = f"{community.repo}/security/advisories/new"
    lines = [
        (
            f"1. **GitHub private vulnerability reporting (preferred):** [open a private report]({advisories}). "
            "The form asks for the affected version and component, and whether you know of active "
            "exploitation. The report stays private until the advisory is published."
        ),
    ]
    contact = str(community.security.get("contact", "")).strip()
    if contact:
        lines.append(
            f'1. **Email:** if you cannot use GitHub, write to **{contact}** with "Security" in the subject.'
        )
    return "\n".join(lines)


def timeline(community: Community) -> str:
    """
    Build the coordinated-disclosure timeline.

    :param community: The community data.
    :returns: Markdown.
    """
    security = community.security
    ack = int(security.get("ack_days", 7))
    triage = int(security.get("triage_days", 14))
    disclosure = int(security.get("disclosure_days", 90))
    return "\n".join(
        (
            "| Step | Target |",
            "| :--- | :----- |",
            f"| Acknowledge the report | within {ack} days |",
            f"| Triage: confirm it, rate its severity (CVSS) and agree a plan with you | within {triage} days |",
            "| Fix a critical or high severity issue | within 30 days of triage |",
            "| Fix a medium or low severity issue | within 90 days of triage, or the next release |",
            f"| Publish the advisory | when the fix ships, or {disclosure} days after the report, whichever is first |",
        )
    )


def reviewed_date(
    community: Community | None, *, previous: str = "", updated: str = ""
) -> str:
    """
    Resolve an ISO ``YYYY-MM-DD`` review date from ``[security] reviewed``.

    Accepts either an explicit ISO date (``2026-01-15``) or an integer year
    (``2026``), keeping ``previous`` or ``updated`` when they already fall in that
    year and falling back to ``<year>-01-01`` otherwise.

    :param community: The community data, or None.
    :param previous: Existing ``last-reviewed`` value, if any.
    :param updated: Fallback release or current date.
    :returns: Date string.
    """
    raw = str(community.security.get("reviewed", "")).strip() if community else ""
    if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", raw):
        return raw
    if re.fullmatch(r"[0-9]{4}", raw):
        if previous.startswith(f"{raw}-"):
            return previous
        if updated.startswith(f"{raw}-"):
            return updated
        return f"{raw}-01-01"
    return previous or updated


def owner(community: Community) -> str:
    """
    Build the policy owner and review line.

    :param community: The community data.
    :returns: Markdown.
    """
    reviewed = str(community.security.get("reviewed", "")).strip()
    lead = (
        f"[@{community.lead}]({profile_url(community.lead)})"
        if community.lead
        else "the lead maintainer"
    )
    line = (
        f"This policy is owned by {lead}, the lead maintainer, and reviewed every year"
    )
    if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", reviewed):
        line += (
            f": last reviewed on {reviewed}, next review due in {int(reviewed[:4]) + 1}"
        )
    elif re.fullmatch(r"[0-9]{4}", reviewed):
        line += f": last reviewed in {reviewed}, next review due in {int(reviewed) + 1}"
    return line + ". A scheduled issue opens each January as a reminder."


# ------------------------------------------------------------------ AI_POLICY


def disclosure(community: Community) -> str:
    """
    Build the commit disclosure rule for AI_POLICY.md from ``[disclosure]``.

    :param community: The community data.
    :returns: Markdown list item.
    """
    cfg = community.agents.get("disclosure", {})
    trailer = str(cfg.get("trailer", "Assisted-by")).strip()
    fmt = str(cfg.get("format", "<Tool>:<model-id>")).strip() or "<Tool>:<model-id>"
    if trailer.lower() == "none" or not trailer:
        return (
            "- **Commits:** no AI commit trailer is required; disclose AI "
            "involvement in the pull request description. `[disclosure]` in "
            "`.config/agents.toml` controls this setting, and squash merges "
            "preserve `## Use of AI` and `## Agent Work` on `main` through `PR_BODY`."
        )
    example = (
        f", for example `{trailer}: Codex:<model-id>`"
        if fmt == "<Tool>:<model-id>"
        else ""
    )
    return (
        f"- **Commits:** add an `{trailer}: {fmt}` trailer to commits with "
        f"substantial AI-generated content{example}. Completion of a line, "
        "renames and formatting do not need it. `[disclosure]` in "
        "`.config/agents.toml` sets the trailer agents are told to write; "
        "squash merges carry `## Use of AI` and `## Agent Work` onto `main` "
        "through `PR_BODY`, while branch commits retain per-commit provenance "
        "and guard CI bot loops."
    )


def agents(community: Community) -> str:
    """
    Build the providers and CI agent channels this repository has set up.

    :param community: The community data.
    :returns: Markdown.
    """
    providers = [
        PROVIDERS.get(key, key)
        for key, on in community.agents.get("providers", {}).items()
        if on
    ]
    intake = community.agents.get("intake", {})
    channels = [text for key, text in CI_CHANNELS.items() if intake.get(key)]
    engine = community.agents.get("engine", {}).get("default", "")
    lines = [
        "Agent files are set up for: "
        + (", ".join(providers) if providers else "no provider")
        + ".",
    ]
    if channels:
        lines += [
            "",
            f"CI agent jobs run on the {PROVIDERS.get(engine, engine)} engine, and only when:",
            "",
            *(f"- {text}" for text in channels),
        ]
    else:
        lines += [
            "",
            "No CI agent jobs are turned on: agents only run locally, started by a person.",
        ]
    review = intake.get("review", "never")
    if review == "always":
        lines += [
            "",
            "An agent leaves review comments on every pull request; it never approves.",
        ]
    elif review == "on-request":
        lines += [
            "",
            "An agent reviews a pull request when a maintainer comments `/review` or adds `agent:review`; it never approves.",
        ]
    return "\n".join(lines)


# ------------------------------------------------------------------ CODE_OF_CONDUCT


def conduct(community: Community) -> str:
    """
    Build the incident-reporting paragraph for ``.github/CODE_OF_CONDUCT.md``.

    :param community: The community data.
    :returns: Markdown.
    """
    contact = str(community.conduct.get("contact", "")).strip()
    if contact:
        channel = (
            f"email **{contact}**. Reports are read only by the maintainers listed in "
            "[MAINTAINERS.md](../MAINTAINERS.md); if a report concerns one of them, say so "
            "and they will not take part in handling it."
        )
    else:
        channel = (
            "contact a maintainer listed in [MAINTAINERS.md](../MAINTAINERS.md) "
            "privately, through a contact on their GitHub profile, and ask for a private "
            "channel. Do not open a public issue."
        )
    return (
        "When an incident does occur, it is important to report it promptly. "
        f"To report a possible violation, {channel}"
    )


# ------------------------------------------------------------------ GOVERNANCE


def governance_model(community: Community) -> str:
    """
    Build the decision-model paragraph for ``GOVERNANCE.md``.

    :param community: The community data.
    :returns: Markdown.
    """
    if community.governance == "council":
        return (
            f"{community.name} is run by a **council of maintainers**, listed in [MAINTAINERS.md](MAINTAINERS.md). "
            "Day-to-day decisions use lazy consensus: a proposal stands if no maintainer objects within a week. "
            "When a maintainer objects and discussion does not resolve it, the maintainers vote, and a simple "
            "majority decides. The lead maintainer runs the vote and breaks ties."
        )
    return (
        f"{community.name} has a **lead maintainer**, listed first in [MAINTAINERS.md](MAINTAINERS.md), "
        "who has the final say. Day-to-day decisions use lazy consensus once there are two or more maintainers: "
        "a proposal stands if no maintainer objects within a week. When maintainers disagree and discussion "
        "does not resolve it, the lead decides and records the reasoning in the issue or pull request."
    )


def governance_ladder(community: Community) -> str:
    """
    Build the contributor ladder and pre-access vetting rule for ``GOVERNANCE.md``.

    :param community: The community data.
    :returns: Markdown.
    """
    council = community.governance == "council"
    agreed_by = "a majority of the maintainers" if council else "the lead"
    reviewed_by = "the maintainers review" if council else "the lead reviews"
    return "\n".join(
        (
            "| Role | How you get there | What you can do |",
            "| :--- | :---------------- | :-------------- |",
            "| **Contributor** | Open an issue, a review or a pull request, following [CONTRIBUTING.md](.github/CONTRIBUTING.md). | Propose changes, review, help others. |",
            "| **Reviewer** | Several merged pull requests and helpful reviews in an area, then a maintainer's nomination. | Triage issues and review pull requests; once granted repository write access, your approval counts toward merging (triage reviews are advisory). |",
            f"| **Maintainer** | Sustained contributions and good judgment as a reviewer, nominated by a maintainer and agreed by {agreed_by}. | Merge pull requests, cut releases, manage settings and secrets as listed in [MAINTAINERS.md](MAINTAINERS.md). |",
            "",
            (
                "Before anyone is given access to sensitive resources (repository admin, the `release` environment or secrets), "
                f"{reviewed_by} their history in the project, and the grant is recorded in [MAINTAINERS.md](MAINTAINERS.md) in a pull request."
            ),
        )
    )


def governance_lifecycle(community: Community) -> str:
    """
    Build the maintainer lifecycle, succession and emeritus rules for ``GOVERNANCE.md``.

    :param community: The community data.
    :returns: Markdown.
    """
    council = community.governance == "council"
    approved_by = "a majority of the maintainers" if council else "the lead"
    removed_by = (
        "a two-thirds majority of the other maintainers" if council else "the lead"
    )
    return "\n".join(
        (
            f"- **Adding:** a pull request that adds the person to `.config/community.toml` (and so to MAINTAINERS.md and CODEOWNERS), approved by {approved_by}.",
            "- **Succession:** stepping back as lead or handing off maintainer control happens openly in a pull request updating `.config/community.toml` after a public vetting period for the incoming candidate, never through off-list credential transfers.",
            "- **Stepping down:** a maintainer can step down at any time; their access is removed and they move to the emeritus list.",
            "- **Inactivity:** a maintainer inactive for six months is asked whether they want to continue, and moves to emeritus after a further month without an answer.",
            f"- **Returning from emeritus:** a former maintainer can request reinstatement by opening an issue or pull request; after a one-week lazy-consensus wait without objection from the active maintainers, they rejoin `.config/community.toml` with {approved_by}'s confirmation.",
            f"- **Removal:** for a breach of the [Code of Conduct](.github/CODE_OF_CONDUCT.md) or of this page, {removed_by} can remove a maintainer and their access.",
            "",
            "Access to release, secrets and admin is removed the day someone leaves the maintainer list.",
        )
    )


def governance_amendments(community: Community) -> str:
    """
    Build the amendments paragraph for ``GOVERNANCE.md``.

    :param community: The community data.
    :returns: Markdown.
    """
    needed = (
        "a two-thirds majority of the maintainers"
        if community.governance == "council"
        else "the lead's approval"
    )
    return (
        f'Changes to this page follow the "larger changes" process above and need {needed}. '
        "It is reviewed every year, with `.github/SECURITY.md`, `.github/AI_POLICY.md` and `MAINTAINERS.md`, "
        "when the yearly review issue opens."
    )


# ------------------------------------------------------------------ MAINTAINERS


def maintainers_table(community: Community) -> str:
    """
    Build the maintainer table: name, handle, role, areas, sensitive access and optional affiliation.

    :param community: The community data.
    :returns: Markdown.
    """
    has_affiliation = any(
        str(entry.get("affiliation", "")).strip() for entry in community.maintainers
    )
    if has_affiliation:
        rows = [
            "| Name | GitHub | Affiliation | Role | Areas | Access to sensitive resources |",
            "| :--- | :----- | :---------- | :--- | :---- | :---------------------------- |",
        ]
    else:
        rows = [
            "| Name | GitHub | Role | Areas | Access to sensitive resources |",
            "| :--- | :----- | :--- | :---- | :---------------------------- |",
        ]
    for index, entry in enumerate(community.maintainers):
        handle = str(entry["github"]).strip().lstrip("@")
        url = profile_url(handle)
        areas = entry.get("areas", [])
        area_text = (
            "all areas"
            if "all" in areas or not areas
            else ", ".join(f"`{area}`" for area in areas)
        )
        access = ", ".join(entry.get("access", [])) or "none"
        role = "Lead" if index == 0 else "Maintainer"
        display_name = _cell(str(entry.get("name") or handle))
        if has_affiliation:
            aff = _cell(str(entry.get("affiliation", ""))) or "-"
            rows.append(
                f"| {display_name} | [@{handle}]({url}) | {aff} | {role} | {area_text} | {access} |"
            )
        else:
            rows.append(
                f"| {display_name} | [@{handle}]({url}) | {role} | {area_text} | {access} |"
            )
    legend = "; ".join(f"**{key}**: {text}" for key, text in ACCESS.items())
    return "\n".join([*rows, "", f"Access: {legend}."])


def emeritus_table(community: Community) -> str:
    """
    Build the emeritus table, or a line saying there is no one yet.

    :param community: The community data.
    :returns: Markdown.
    """
    people = community.config.get("emeritus", [])
    if not people:
        return "None yet."
    rows = ["| Name | GitHub | Years |", "| :--- | :----- | :---- |"]
    rows += [
        f"| {_cell(entry.get('name', ''))} | [@{entry.get('github', '')}]({profile_url(entry.get('github', ''))}) | {_cell(str(entry.get('years', '')))} |"
        for entry in people
    ]
    return "\n".join(rows)


# ------------------------------------------------------------------ helpers


def profile_url(handle: str) -> str:
    """Return the URL of a user's profile, or of an ``org/team`` team page."""
    clean = str(handle).strip().lstrip("@")
    if "/" in clean:
        org, team = clean.split("/", 1)
        return f"https://github.com/orgs/{org}/teams/{team}"
    return f"https://github.com/{clean}"


_profile = profile_url


def _stale_days(path: Path) -> dict[str, int]:
    """Return the stale bot's day counts: ``days-before-{issue,pr}-{stale,close}``."""
    text = path.read_text(encoding="utf-8") if path.is_file() else ""
    defaults = {"issue-stale": 365, "issue-close": -1, "pr-stale": 60, "pr-close": 14}
    found = {key: re.search(rf"days-before-{key}:\s*(-?\d+)", text) for key in defaults}
    return {
        key: int(match[1]) if match else defaults[key] for key, match in found.items()
    }


def _cell(text: str) -> str:
    return " ".join(str(text).replace("|", "\\|").split())


def _toml(path: Path) -> dict[str, Any]:
    return tomllib.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
