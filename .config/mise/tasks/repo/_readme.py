# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
"""
The README standard: the managed regions of README.md and the README checks.

``mise run repo:gen`` calls :func:`render` and :func:`splice` to rewrite each
region between ``<!-- >>> hello-agentic:<name> -->`` and ``<!-- <<< hello-agentic:<name> -->``
from the project files, and ``mise run core:readme`` calls :func:`check`. The
sections outside the markers belong to the project and are never touched.

Inputs, all read at run time so the regions follow the repo as it changes:

- ``.config/readme.toml``: size, primary, status note, logo, the OpenSSF Best
  Practices id, and the registries releases publish to.
- ``.config/agents.toml``: the project name, repository and docs URLs.
- The manifests (``pyproject.toml``, ``Cargo.toml``, ``package.json``): the
  tagline, package names, the Python range, MSRV and Node version.
- ``.github/settings.toml``: Discussions and private vulnerability reporting.
- ``CITATION.cff``: the BibTeX entry.

Standard library only, so it runs before ``mise run setup``.
"""

from __future__ import annotations

import html
import json
import re
import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Any

__all__ = [
    "REGIONS",
    "Package",
    "Project",
    "check",
    "load",
    "published_readmes",
    "render",
    "splice",
]

REGIONS: Annotated[
    tuple[str, ...],
    "The managed regions, in README order.",
] = (
    "header",
    "badges",
    "links",
    "status",
    "install",
    "packages",
    "docs",
    "contributing",
    "support",
    "license",
    "citation",
)
MAX_LINES: Annotated[int, "core:readme warns past this many lines."] = 300
MAX_BADGES: Annotated[int, "core:readme warns past this many badges."] = 9
LICENSE_BADGE: Annotated[str, "The Apache-2.0 badge image."] = (
    "https://img.shields.io/badge/License-Apache%202.0-blue"
)
CFF_BIBTEX_TYPES: Annotated[
    dict[str, str],
    "Citation File Format types mapped to GitHub ruby-cff BibTeX entry types.",
] = {
    "article": "article",
    "magazine-article": "article",
    "newspaper-article": "article",
    "book": "book",
    "pamphlet": "booklet",
    "conference-paper": "inproceedings",
    "conference": "proceedings",
    "proceedings": "proceedings",
    "manual": "manual",
    "report": "techreport",
    "unpublished": "unpublished",
    "software": "software",
    "software-code": "software",
    "software-container": "software",
    "software-executable": "software",
    "software-virtual-machine": "software",
    "data": "misc",
    "database": "misc",
    "generic": "misc",
}
SAFE_LINK: Annotated[
    re.Pattern[str],
    "Link targets a registry page can resolve: absolute URLs, mail and anchors.",
] = re.compile(r"^(?:https?:|mailto:|#)")
MD_LINK: Annotated[re.Pattern[str], "Inline Markdown link or image targets."] = (
    re.compile(r"!?\[[^\]]*\]\(\s*<?([^)\s>]+)")
)
REF_LINK: Annotated[re.Pattern[str], "Reference-style link definitions."] = re.compile(
    r"^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)"
)
HTML_LINK: Annotated[re.Pattern[str], "HTML href, src and srcset attributes."] = (
    re.compile(r"""\b(href|src|srcset)\s*=\s*["']([^"']+)["']""")
)
FENCE: Annotated[re.Pattern[str], "A code fence line and its info string."] = (
    re.compile(r"^\s*(```+|~~~+)[ \t]*(.*)$")
)
REGION_MARKER: Annotated[
    re.Pattern[str],
    "A standalone managed-region open or close marker line.",
] = re.compile(
    r"^\s*<!--\s*(?P<dir>>>>|<<<)\s*hello-agentic:(?P<name>[a-z0-9-]+)\s*-->\s*$"
)


@dataclass(frozen=True)
class Package:
    """
    One package of the repo, as the Packages table lists it.

    :param name: The name it is installed by.
    :param path: Its folder, relative to the root (``.`` for the root package).
    :param registry: ``pypi``, ``crates`` or ``npm`` when releases publish it,
        else empty (an app or a private package).
    :param kind: ``python``, ``rust``, ``cli`` or ``node``.
    """

    name: str
    path: str
    registry: str
    kind: str


@dataclass(frozen=True)
class Project:
    """
    Everything the managed regions are built from.

    :param name: The project name.
    :param repo: The repository URL, ``https://github.com/<owner>/<name>``.
    :param docs: The documentation URL.
    :param tagline: The primary manifest's description.
    :param size: The template size: minimal, general, python, rust, web or polyglot.
    :param primary: The primary language: python, rust or web.
    :param status: The status note; empty for none.
    :param bestpractices_id: The OpenSSF Best Practices project id, or empty.
    :param logo_light: Repo path of the logo for light backgrounds, or empty.
    :param logo_dark: Repo path of the logo for dark backgrounds, or empty.
    :param publish: Registries releases publish to (dry runs left out).
    :param pypi_index: ``pypi`` or ``testpypi``.
    :param packages: The repo's packages and apps.
    :param files: Repo paths that exist and change what the regions say.
    :param ci_workflow: The workflow file the CI badge shows.
    :param extra_badges: More badges: (row, alt text, image URL, link URL),
        where row is package, quality or community.
    :param requirements: Requirement phrases for the Installation section.
    :param discussions: Whether GitHub Discussions are on.
    :param private_reporting: Whether private vulnerability reporting is on.
    """

    name: str
    repo: str
    docs: str
    tagline: str
    size: str
    primary: str
    status: str
    bestpractices_id: str
    logo_light: str
    logo_dark: str
    publish: tuple[str, ...]
    pypi_index: str
    packages: tuple[Package, ...]
    files: frozenset[str]
    ci_workflow: str
    extra_badges: tuple[tuple[str, str, str, str], ...]
    requirements: tuple[str, ...]
    discussions: bool
    private_reporting: bool

    @property
    def slug(self) -> str:
        """The ``<owner>/<name>`` part of the repository URL."""
        return self.repo.removeprefix("https://github.com/")

    def blob(self, path: str) -> str:
        """
        Link to a file on the default branch.

        :param path: A repo path.
        :returns: Its absolute URL, which every registry page resolves.
        """
        return f"{self.repo}/blob/main/{path}"


def load(root: Path) -> Project:
    """
    Read the project files the regions are built from.

    :param root: The repository root.
    :returns: The project.
    """
    config = _toml(root / ".config/readme.toml")
    readme = config.get("readme", {})
    # agents.toml names a rendered repo; a repo without one names itself here.
    project = _toml(root / ".config/agents.toml").get("project") or config.get(
        "project", {}
    )
    settings = _toml(root / ".github/settings.toml")
    publish = tuple(readme.get("publish", []))
    ci = readme.get("ci_workflow", "main.yml")
    return Project(
        name=project.get("name", root.name),
        repo=project.get("repo", ""),
        docs=project.get("docs", ""),
        tagline=tagline(root) or project.get("description", ""),
        size=readme.get("size", "general"),
        primary=readme.get("primary", "python"),
        status=readme.get("status", ""),
        bestpractices_id=str(readme.get("bestpractices_id", "")),
        logo_light=readme.get("logo_light", ""),
        logo_dark=readme.get("logo_dark", ""),
        publish=publish,
        pypi_index=readme.get("pypi_index", "pypi"),
        packages=tuple(packages(root, publish)),
        files=_files(root, ci),
        ci_workflow=ci,
        extra_badges=tuple(
            (badge.get("row", "quality"), badge["alt"], badge["image"], badge["link"])
            for badge in readme.get("extra_badges", [])
        ),
        requirements=tuple(requirements(root, publish)),
        discussions=bool(settings.get("repository", {}).get("has_discussions")),
        private_reporting=bool(
            settings.get("security", {}).get("private_vulnerability_reporting")
        ),
    )


def _files(root: Path, ci: str) -> frozenset[str]:
    """List the paths (and features) that change what the regions say."""
    found = {
        path
        for path in (
            "examples",
            "docs",
            "zensical.toml",
            "Dockerfile",
            "CITATION.cff",
            "ROADMAP.md",
            "AGENTS.md",
            ".github/AI_POLICY.md",
            ".github/CODE_OF_CONDUCT.md",
            "DEVELOPING.md",
            "apps/api/Dockerfile",
            "apps/desktop",
            f".github/workflows/{ci}",
            ".github/workflows/agents-verify.yml",
        )
        if (root / path).exists()
    }
    workflows = sorted((root / ".github/workflows").glob("*.yml"))
    if any("ossf/scorecard-action" in (_read(path) or "") for path in workflows):
        found.add("scorecard")
    zensical_text = _read(root / "zensical.toml") or ""
    if re.search(r"(?m)^\[project\.plugins\.llmstxt\]", zensical_text):
        found.add("llms.txt")
    if re.search(r"(?m)^\[project\.plugins\.mike\]", zensical_text):
        found.add("mike")
    return frozenset(found)


def tagline(root: Path) -> str:
    """
    Find the project's one-line description in its primary manifest.

    :param root: The repository root.
    :returns: The root ``pyproject.toml`` description, else the root crate's or
        the root ``package.json``'s; empty when none has one.
    """
    for description in manifest_descriptions(root).values():
        if description:
            return description
    return ""


def manifest_descriptions(root: Path) -> dict[str, str]:
    """
    Collect the descriptions of the root manifests that publish, which must agree.

    :param root: The repository root.
    :returns: Manifest path to description, in priority order.
    """
    found: dict[str, str] = {}
    for rel in ("pyproject.toml", "packages/python/pyproject.toml"):
        pyproject = _toml(root / rel).get("project", {})
        if "description" in pyproject:
            found[rel] = pyproject["description"]
            break
    cargo = _toml(root / "Cargo.toml")
    for table in (
        cargo.get("package", {}),
        cargo.get("workspace", {}).get("package", {}),
    ):
        if isinstance(table.get("description"), str):
            found["Cargo.toml"] = table["description"]
            break
    node = _json(root / "package.json")
    # A private package.json is a workspace root, never published.
    if node.get("description") and not node.get("private"):
        found["package.json"] = node["description"]
    return found


def packages(root: Path, publish: tuple[str, ...]) -> list[Package]:
    """
    List the repo's packages and apps from their manifests.

    :param root: The repository root.
    :param publish: Registries releases publish to.
    :returns: The root package first, then crates, packages and apps by path.
    """
    found: list[Package] = []
    if name := _toml(root / "pyproject.toml").get("project", {}).get("name"):
        found.append(Package(name, ".", "pypi" if "pypi" in publish else "", "python"))
    if crate := _crate(root / "Cargo.toml", publish):
        found.append(Package(crate[0], ".", crate[1], crate[2]))
    for manifest in sorted(root.glob("crates/*/Cargo.toml")):
        folder = manifest.parent.relative_to(root).as_posix()
        python = _toml(manifest.parent / "pyproject.toml").get("project", {})
        node = _json(manifest.parent / "package.json")
        if python.get("name"):
            registry = "pypi" if "pypi" in publish else ""
            found.append(Package(python["name"], folder, registry, "python"))
        elif node.get("name"):
            registry = "npm" if "npm" in publish else ""
            found.append(Package(node["name"], folder, registry, "node"))
        elif crate := _crate(manifest, publish):
            found.append(Package(crate[0], folder, crate[1], crate[2]))
    for manifest in sorted(
        [
            *root.glob("packages/*/pyproject.toml"),
            *root.glob("packages/*/package.json"),
            *root.glob("apps/*/package.json"),
            *root.glob("apps/*/pyproject.toml"),
        ]
    ):
        folder = manifest.parent.relative_to(root).as_posix()
        if manifest.name == "pyproject.toml":
            name = _toml(manifest).get("project", {}).get("name", "")
            kind = "python"
            registry = (
                "pypi" if folder == "packages/python" and "pypi" in publish else ""
            )
        else:
            name, kind, registry = _json(manifest).get("name", ""), "node", ""
        if name and not any(package.path == folder for package in found):
            found.append(Package(name, folder, registry, kind))
    return found


def requirements(root: Path, publish: tuple[str, ...]) -> list[str]:
    """
    Build the requirement phrases for the Installation section.

    :param root: The repository root.
    :param publish: Registries releases publish to.
    :returns: Phrases such as ``Python >=3.11`` and ``Rust 1.98+``.
    """
    phrases: list[str] = []
    if "pypi" in publish:
        for rel in ("pyproject.toml", "packages/python/pyproject.toml"):
            if spec := _toml(root / rel).get("project", {}).get("requires-python"):
                phrases.append(f"Python {spec}")
                break
    if "crates" in publish:
        cargo = _toml(root / "Cargo.toml")
        msrv = cargo.get("workspace", {}).get("package", {}).get(
            "rust-version"
        ) or cargo.get("package", {}).get("rust-version")
        if isinstance(msrv, str):
            phrases.append(f"Rust {msrv}+ (MSRV)")
    if "npm" in publish:
        for manifest in sorted(root.glob("crates/*/package.json")):
            if node := _json(manifest).get("engines", {}).get("node"):
                phrases.append(f"Node {node}")
                break
    if (root / "apps/desktop").is_dir():
        phrases.append("Linux, macOS or Windows for the desktop app")
    return phrases


def render(project: Project, root: Path) -> dict[str, str]:
    """
    Build the text of every managed region.

    :param project: The project, from :func:`load`.
    :param root: The repository root (for the citation and the CLI's installer).
    :returns: Region name to text; an empty text leaves the region empty.
    """
    return {
        "header": header(project),
        "badges": badges(project),
        "links": links(project),
        "status": f"> [!NOTE]\n> {project.status}" if project.status else "",
        "install": install(project, root),
        "packages": packages_table(project),
        "docs": docs(project),
        "contributing": contributing(project),
        "support": support(project),
        "license": license_section(project, root),
        "citation": citation(project, root),
    }


def _scan_markers(text: str, filename: str = "<text>") -> list[tuple[str, int, int]]:
    """
    Find and validate every ``hello-agentic:<name>`` region span outside code fences.

    :param text: The Markdown file text.
    :param filename: Path shown in error messages.
    :returns: List of ``(name, open_line_idx, close_line_idx)`` in file order.
    :raises ValueError: On nested, unclosed, unmatched, mismatched or duplicate
        (non-``demo``) markers.
    """
    fence = ""
    opened: tuple[str, int] | None = None
    seen: set[str] = set()
    spans: list[tuple[str, int, int]] = []
    for idx, line in enumerate(text.splitlines()):
        number = idx + 1
        fenced = FENCE.match(line)
        if fence:
            if (
                fenced
                and fenced[1][0] == fence[0]
                and len(fenced[1]) >= len(fence)
                and not fenced[2].strip()
            ):
                fence = ""
            continue
        if fenced and not (fenced[1][0] == "`" and "`" in fenced[2]):
            fence = fenced[1]
            continue
        marker = REGION_MARKER.match(line)
        if not marker:
            continue
        direction, name = marker["dir"], marker["name"]
        if direction == ">>>":
            if opened is not None:
                raise ValueError(
                    f"{filename}:{number}: nested hello-agentic:{name} inside unclosed"
                    f" hello-agentic:{opened[0]} (opened at line {opened[1] + 1})"
                )
            if name != "demo" and name in seen:
                raise ValueError(
                    f"{filename}:{number}: duplicate hello-agentic:{name} marker"
                )
            opened = (name, idx)
        elif opened is None:
            raise ValueError(
                f"{filename}:{number}: unexpected closing marker for hello-agentic:{name}"
            )
        elif opened[0] != name:
            raise ValueError(
                f"{filename}:{number}: mismatched closing marker hello-agentic:{name}"
                f" for hello-agentic:{opened[0]} (opened at line {opened[1] + 1})"
            )
        else:
            seen.add(name)
            spans.append((name, opened[1], idx))
            opened = None
    if opened is not None:
        raise ValueError(
            f"{filename}:{opened[1] + 1}: unclosed hello-agentic:{opened[0]} marker"
        )
    return spans


def _validate_markers(text: str, filename: str = "<text>") -> None:
    """Verify every ``hello-agentic:<name>`` region marker outside code fences is balanced."""
    _scan_markers(text, filename)


def splice(text: str, regions: dict[str, str], *, filename: str = "<text>") -> str:
    """
    Replace the body of each managed region that ``text`` has.

    :param text: The README.
    :param regions: Region name to its new body.
    :param filename: Path shown in marker validation errors.
    :returns: The README with each region's body replaced; regions the README
        does not mark, and everything outside the markers, are kept.
    :raises ValueError: If any region marker in ``text`` is malformed.
    """
    spans = _scan_markers(text, filename)
    lines = text.splitlines(keepends=True)
    out: list[str] = []
    cursor = 0
    for name, open_idx, close_idx in spans:
        if name not in regions:
            continue
        out.extend(lines[cursor : open_idx + 1])
        body = regions[name]
        if body:
            out.append(f"{body}\n")
        out.append(lines[close_idx])
        cursor = close_idx + 1
    out.extend(lines[cursor:])
    return "".join(out)


# ------------------------------------------------------------------ regions


def header(project: Project) -> str:
    """
    Build the header: the logo (or a title) and the tagline.

    :param project: The project.
    :returns: Centered HTML.
    """
    name_attr = html.escape(project.name, quote=True)
    name_text = html.escape(project.name, quote=False)
    tagline_text = html.escape(project.tagline, quote=False)
    if project.logo_light:
        light = html.escape(_raw(project, project.logo_light), quote=True)
        dark = html.escape(
            _raw(project, project.logo_dark or project.logo_light), quote=True
        )
        title = "\n".join(
            (
                '<h1 align="center">',
                "  <picture>",
                f'    <source media="(prefers-color-scheme: dark)" srcset="{dark}">',
                f'    <img alt="{name_attr}" src="{light}" width="320">',
                "  </picture>",
                "</h1>",
            )
        )
    else:
        title = f'<h1 align="center">{name_text}</h1>'
    return f'{title}\n\n<p align="center">\n  <em>{tagline_text}</em>\n</p>'


def badges(project: Project) -> str:
    """
    Build the badge rows: package, quality, then community (one row when <= 3).

    :param project: The project.
    :returns: Centered HTML, one row per group, or a single row for <= 3 badges.
    """
    rows = [row for row in badge_rows(project) if row]
    if sum(len(row) for row in rows) <= 3:  # noqa: PLR2004 - small badge sets sit on one row
        rows = [[badge for row in rows for badge in row]]
    lines = ['<p align="center">']
    for index, row in enumerate(rows):
        if index:
            lines.append("  <br/>")
        for alt, image, link in row:
            lines += [
                f'  <a href="{html.escape(link, quote=True)}">',
                f'    <img src="{html.escape(image, quote=True)}" alt="{html.escape(alt, quote=True)}">',
                "  </a>",
            ]
    lines.append("</p>")
    return "\n".join(lines)


def badge_rows(project: Project) -> list[list[tuple[str, str, str]]]:
    """
    Choose the badges for each row, by size and by what the repo has.

    :param project: The project.
    :returns: Rows of (alt text, image URL, link URL).
    """
    repo, slug = project.repo, project.slug
    package: list[tuple[str, str, str]] = []
    for item in project.packages:
        package += _registry_badges(project, item)
    if not package:
        package = [
            (
                "GitHub Release",
                f"https://img.shields.io/github/v/release/{slug}?label=Release",
                f"{repo}/releases",
            )
        ]
    quality: list[tuple[str, str, str]] = []
    ci = f"{repo}/actions/workflows/{project.ci_workflow}"
    if f".github/workflows/{project.ci_workflow}" in project.files:
        quality.append(("CI", f"{ci}/badge.svg?branch=main", ci))
    if project.size != "minimal" and "scorecard" in project.files:
        quality.append(
            (
                "OpenSSF Scorecard",
                f"https://api.scorecard.dev/projects/github.com/{slug}/badge",
                f"https://scorecard.dev/viewer/?uri=github.com/{slug}",
            )
        )
    if project.size != "minimal" and project.bestpractices_id:
        best = f"https://www.bestpractices.dev/projects/{project.bestpractices_id}"
        quality.append(("OpenSSF Best Practices", f"{best}/badge", best))
    if (
        project.size != "minimal"
        and ".github/workflows/agents-verify.yml" in project.files
    ):
        quality.append(
            (
                "Agent-ready",
                f"{repo}/actions/workflows/agents-verify.yml/badge.svg?branch=main",
                f"{repo}/actions/workflows/agents-verify.yml",
            )
        )
    community = [("License: Apache 2.0", LICENSE_BADGE, project.blob("LICENSE"))]
    rows = {"package": package, "quality": quality, "community": community}
    for row, alt, image, link in project.extra_badges:
        rows.get(row, quality).append((alt, image, link))
    return [package, quality, community]


def _registry_badges(project: Project, package: Package) -> list[tuple[str, str, str]]:
    """Build one published package's registry badges (none for testpypi)."""
    if package.registry == "pypi" and project.pypi_index == "pypi":
        page = f"https://pypi.org/project/{package.name}/"
        found = [
            ("PyPI version", f"https://img.shields.io/pypi/v/{package.name}", page)
        ]
        if package.path in {".", "packages/python"}:
            found.append(
                (
                    "Python versions",
                    f"https://img.shields.io/pypi/pyversions/{package.name}",
                    page,
                )
            )
        return found
    if package.registry == "crates" and package.kind == "rust":
        return [
            (
                "crates.io",
                f"https://img.shields.io/crates/v/{package.name}",
                f"https://crates.io/crates/{package.name}",
            )
        ]
    if package.registry == "npm":
        return [
            (
                "npm",
                f"https://img.shields.io/npm/v/{package.name}",
                f"https://www.npmjs.com/package/{package.name}",
            )
        ]
    return []


def links(project: Project) -> str:
    """
    Build the link row under the badges.

    :param project: The project.
    :returns: Centered HTML.
    """
    items = [("Documentation", project.docs)]
    if "examples" in project.files:
        items.append(("Examples", _examples(project)))
    if "ROADMAP.md" in project.files:
        roadmap = (
            f"{_docs_site(project)}/project/roadmap/"
            if "zensical.toml" in project.files
            else project.blob("ROADMAP.md")
        )
    else:
        roadmap = f"{project.repo}/milestones"
    items += [
        ("Changelog", project.blob("CHANGELOG.md")),
        ("Roadmap", roadmap),
        ("Issues", f"{project.repo}/issues"),
    ]
    if project.discussions:
        items.append(("Discussions", f"{project.repo}/discussions"))
    body = " |\n".join(
        f'  <a href="{html.escape(url, quote=True)}">{html.escape(label, quote=False)}</a>'
        for label, url in items
    )
    return f'<p align="center">\n{body}\n</p>'


def install(project: Project, root: Path) -> str:
    """
    Build the Installation section: requirements, then one block per channel.

    :param project: The project.
    :param root: The repository root.
    :returns: Markdown; empty when releases publish nothing.
    """
    channels = _channels(project, root)
    if not channels:
        return ""
    order = {"python": "pypi", "rust": "crates", "web": "npm"}.get(project.primary, "")
    channels.sort(key=lambda channel: channel[0] != order)
    parts = ["## Installation"]
    if project.requirements:
        parts.append("Requires " + _join(list(project.requirements)) + ".")
    for _, label, commands in channels:
        parts.append(label)
        if commands:
            parts.append("```bash\n" + "\n".join(commands) + "\n```")
    return "\n\n".join(parts)


def _channels(project: Project, root: Path) -> list[tuple[str, str, list[str]]]:
    """List (registry, label, commands) for each published channel."""
    channels: list[tuple[str, str, list[str]]] = []
    for package in project.packages:
        if package.registry == "pypi" and package.path in {".", "packages/python"}:
            channels.append(("pypi", *_pypi(project, package.name)))
        elif package.registry == "crates" and package.kind == "rust":
            channels.append(
                (
                    "crates",
                    "The Rust library, from crates.io:",
                    [f"cargo add {package.name}"],
                )
            )
        elif package.registry == "crates" and package.kind == "cli":
            channels.append(("crates", *_cli(project, package, root)))
        elif package.registry == "npm":
            label = "The WebAssembly package, from npm:"
            channels.append(
                (
                    "npm",
                    label,
                    [f"pnpm add {package.name}", f"# or: npm install {package.name}"],
                )
            )
    if "ghcr" in project.publish and (
        "Dockerfile" in project.files or "apps/api/Dockerfile" in project.files
    ):
        image = f"ghcr.io/{project.slug.lower()}"
        commands: list[str] = []
        if "Dockerfile" in project.files:
            commands.append(f"docker run --rm {image}:latest --help")
        if "apps/api/Dockerfile" in project.files:
            commands.append(f"docker run --rm -p 8000:8000 {image}-api:latest")
        label = (
            "The container images, from GitHub Container Registry:"
            if len(commands) > 1
            else "The container image, from GitHub Container Registry:"
        )
        channels.append(("ghcr", label, commands))
    if "apps/desktop" in project.files:
        channels.append(
            (
                "desktop",
                f"The desktop app: download the installer for your platform from the [latest release]({project.repo}/releases/latest).",
                [],
            )
        )
    return channels


def _pypi(project: Project, name: str) -> tuple[str, list[str]]:
    """Build the PyPI (or TestPyPI) channel."""
    if project.pypi_index == "testpypi":
        return (
            "From TestPyPI (this showcase publishes there, not to PyPI):",
            [
                f"pip install --index-url https://test.pypi.org/simple/ --extra-index-url https://pypi.org/simple/ {name}"
            ],
        )
    return ("From PyPI:", [f"uv add {name}", f"# or: pip install {name}"])


def _cli(project: Project, package: Package, root: Path) -> tuple[str, list[str]]:
    """Build the command line's channel: cargo install, plus dist's installers."""
    commands = [f"cargo install {package.name}"]
    dist = _toml(root / "dist-workspace.toml").get("dist") or (
        _toml(root / "Cargo.toml")
        .get("workspace", {})
        .get("metadata", {})
        .get("dist", {})
    )
    installers = dist.get("installers", [])
    if "shell" in installers:
        # dist names installers after the package, not the binary it installs.
        commands += [
            "# or a prebuilt binary (Linux and macOS):",
            f"curl --proto '=https' --tlsv1.2 -LsSf {project.repo}/releases/latest/download/{package.name}-installer.sh | sh",
        ]
    if "powershell" in installers:
        commands += [
            "# or on Windows (PowerShell):",
            f'powershell -ExecutionPolicy Bypass -c "irm {project.repo}/releases/latest/download/{package.name}-installer.ps1 | iex"',
        ]
    return ("The command line, from crates.io or as a prebuilt binary:", commands)


def packages_table(project: Project) -> str:
    """
    Build the Packages table; single-package repos have none.

    :param project: The project.
    :returns: Markdown, or empty for one package.
    """
    if len(project.packages) < 2:  # noqa: PLR2004 - one package needs no table
        return ""
    lines = [
        "## Packages",
        "",
        "| Package | Path | Registry | Docs |",
        "| :-- | :-- | :-- | :-- |",
    ]
    for package in project.packages:
        path = "/" if package.path == "." else f"{package.path}/"
        readme = project.blob(
            "README.md" if package.path == "." else f"{package.path}/README.md"
        )
        lines.append(
            f"| [`{package.name}`]({readme}) | `{path}` | {_registry_cell(project, package)} | {_docs_cell(project, package)} |"
        )
    return "\n".join(lines)


def _registry_cell(project: Project, package: Package) -> str:
    """Link a package's registry page, or say it is not published."""
    badges = _registry_badges(project, package)
    if badges:
        alt, image, link = badges[0]
        return f"[![{alt}]({image})]({link})"
    if package.registry == "pypi":
        return f"[TestPyPI](https://test.pypi.org/project/{package.name}/)"
    if (
        package.path == "apps/api"
        and "ghcr" in project.publish
        and "apps/api/Dockerfile" in project.files
    ):
        return f"[GHCR]({project.repo}/pkgs/container/{project.slug.rsplit('/', 1)[-1].lower()}-api)"
    if package.path.startswith("apps/"):
        return "app, not published"
    return "not published"


def _docs_cell(project: Project, package: Package) -> str:
    """Link a package's API docs: docs.rs for published crates, else the docs site."""
    if package.registry == "crates" and package.kind == "rust":
        return f"[docs.rs](https://docs.rs/{package.name})"
    return f"[Docs]({project.docs})"


def docs(project: Project) -> str:
    """
    Build the Documentation section: deep links into the docs.

    :param project: The project.
    :returns: Markdown.
    """
    lines = ["## Documentation", ""]
    if "zensical.toml" in project.files:
        base = _docs_site(project)
        lines += [
            f"- [Getting started]({base}/getting-started/): install it and run it for the first time.",
            f"- [Guides]({base}/guides/): how to use each part of {project.name}.",
            f"- [Concepts]({base}/concepts/): how {project.name} works and why.",
            f"- [Reference]({base}/reference/): every module, command and option.",
        ]
        if "examples" in project.files:
            lines.append(
                f"- [Examples]({_examples(project)}): runnable examples, tested in CI."
            )
        if "llms.txt" in project.files:
            lines.append(
                f"- [llms.txt]({base}/llms.txt): the docs index for AI agents "
                "(every page also has a Markdown copy)."
            )
    else:
        lines.append(
            f"- [Developing]({project.blob('DEVELOPING.md')}): the tools and every `mise run` task."
        )
        if "examples" in project.files:
            lines.append(
                f"- [Examples]({_examples(project)}): runnable examples, tested in CI."
            )
    lines.append(
        f"- [Changelog]({project.blob('CHANGELOG.md')}): what changed in each release."
    )
    return "\n".join(lines)


def contributing(project: Project) -> str:
    """
    Build the Contributing section, with the setup a contributor runs.

    :param project: The project.
    :returns: Markdown; each policy file is linked when the repo has it.
    """
    folder = project.slug.rsplit("/", 1)[-1]
    guides = f"[CONTRIBUTING.md]({project.blob('.github/CONTRIBUTING.md')}) covers the workflow"
    if "DEVELOPING.md" in project.files:
        guides += f" and [DEVELOPING.md]({project.blob('DEVELOPING.md')}) the tools"
    rules = [
        (
            "Sign off every commit (`git commit -s`) under the "
            "[Developer Certificate of Origin](https://developercertificate.org)."
        )
    ]
    agents = []
    if "AGENTS.md" in project.files:
        agents.append(f"AI coding agents read [AGENTS.md]({project.blob('AGENTS.md')})")
    if ".github/AI_POLICY.md" in project.files:
        agents.append(
            f"AI-assisted contributions follow [AI_POLICY.md]({project.blob('.github/AI_POLICY.md')})"
        )
    if agents:
        rules.append("; ".join(agents) + ".")
    if ".github/CODE_OF_CONDUCT.md" in project.files:
        rules.append(
            f"Everyone follows the [Code of Conduct]({project.blob('.github/CODE_OF_CONDUCT.md')})."
        )
    return "\n".join(
        (
            "## Contributing",
            "",
            (
                f"Contributions are welcome: {guides}. Set up a checkout with "
                "[mise](https://mise.jdx.dev), which installs every pinned tool:"
            ),
            "",
            "```bash",
            f"git clone {project.repo}.git",
            f"cd {folder}",
            "mise trust && mise run setup",
            "```",
            "",
            " ".join(rules),
        )
    )


def support(project: Project) -> str:
    """
    Build the Support & Security section.

    :param project: The project.
    :returns: Markdown.
    """
    lines = [
        "## Support & Security",
        "",
        f"- Questions and help: [SUPPORT.md]({project.blob('.github/SUPPORT.md')}).",
    ]
    if project.private_reporting:
        lines.append(
            f"- Report a vulnerability privately through [GitHub]({project.repo}/security/advisories/new), "
            f"never in a public issue; [SECURITY.md]({project.blob('.github/SECURITY.md')}) has the policy."
        )
    else:
        lines.append(
            f"- Report a vulnerability as [SECURITY.md]({project.blob('.github/SECURITY.md')}) describes, never in a public issue."
        )
    return "\n".join(lines)


def license_section(project: Project, root: Path) -> str:
    """
    Build the License section.

    :param project: The project.
    :param root: The repository root.
    :returns: Markdown.
    """
    text = (
        f"Licensed under the Apache License 2.0. See the [LICENSE]({project.blob('LICENSE')}) and "
        f"[NOTICE]({project.blob('NOTICE')}) files for details. Every file carries SPDX license and "
        f"copyright tags, or an entry in [REUSE.toml]({project.blob('REUSE.toml')}), following the "
        "[REUSE specification](https://reuse.software)."
    )
    if (root / ".config/mise/tasks/release/notices").is_file():
        text += " Each release attaches `THIRD_PARTY_LICENSES.txt`, the licenses of the runtime dependencies."
    return f"## License\n\n{text}"


def citation(project: Project, root: Path) -> str:
    """
    Build the Citation section from CITATION.cff.

    :param project: The project.
    :param root: The repository root.
    :returns: Markdown with a BibTeX entry; empty without CITATION.cff.
    """
    cff = _cff(_read(root / "CITATION.cff") or "")
    if not cff:
        return ""
    key = re.sub(r"[^a-z0-9]+", "_", project.name.lower()).strip("_")
    pref = cff.get("preferred-citation")
    if isinstance(pref, dict) and pref.get("title"):
        entry_type = CFF_BIBTEX_TYPES.get(str(pref.get("type", "")).lower(), "misc")
        authors = (
            " and ".join(pref.get("authors") or cff.get("authors", [])) or project.name
        )
        fields = [
            f"  author = {{{authors}}}",
            f"  title = {{{pref['title']}}}",
        ]
        for bib_key in ("journal", "booktitle", "publisher"):
            if val := pref.get(bib_key):
                fields.append(f"  {bib_key} = {{{val}}}")
        if year := _match_year(
            str(pref.get("year") or pref.get("date-released") or "")
        ):
            fields.append(f"  year = {{{year}}}")
        for bib_key in ("version", "doi"):
            if val := pref.get(bib_key):
                fields.append(f"  {bib_key} = {{{val}}}")
        if url := pref.get("url") or cff.get("repository-code") or project.repo:
            fields.append(f"  url = {{{url}}}")
    else:
        entry_type = CFF_BIBTEX_TYPES.get(
            str(cff.get("type", "software")).lower(), "software"
        )
        authors = " and ".join(cff.get("authors", [])) or project.name
        fields = [
            f"  author = {{{authors}}}",
            f"  title = {{{cff.get('title', project.name)}}}",
        ]
        if version := cff.get("version"):
            fields.append(f"  version = {{{version}}}")
        if year := _year(cff, root):
            fields.append(f"  year = {{{year}}}")
        if doi := cff.get("doi"):
            fields.append(f"  doi = {{{doi}}}")
        fields.append(f"  url = {{{cff.get('repository-code', project.repo)}}}")
    return "\n".join(
        (
            "## Citation",
            "",
            (
                f'If you use {project.name} in your research, please cite it (GitHub\'s "Cite this repository" '
                f"button reads the same [CITATION.cff]({project.blob('CITATION.cff')})):"
            ),
            "",
            "```bibtex",
            f"@{entry_type}{{{key},",
            ",\n".join(fields),
            "}",
            "```",
        )
    )


# ------------------------------------------------------------------ checks


def published_readmes(root: Path) -> list[Path]:
    """
    List the READMEs a registry also shows, which must be publish-safe.

    :param root: The repository root.
    :returns: The root README when a root manifest publishes it, then
        ``crates/*/README.md`` and ``packages/*/README.md``.
    """
    found: list[Path] = []
    node = _json(root / "package.json")
    root_publishes = any(
        (root / name).is_file() for name in ("pyproject.toml", "Cargo.toml")
    ) or (bool(node) and not node.get("private"))
    if root_publishes and (root / "README.md").is_file():
        found.append(root / "README.md")
    found += sorted(
        [*root.glob("crates/*/README.md"), *root.glob("packages/*/README.md")]
    )
    return found


def check(root: Path) -> tuple[list[str], list[str]]:
    """
    Check the READMEs against the standard.

    :param root: The repository root.
    :returns: (errors, warnings). Errors: a relative link or image, or a Mermaid
        or math block, in a published README; root manifests whose descriptions
        disagree. Warnings: a README over the line or badge budget.
    """
    errors: list[str] = []
    warnings: list[str] = []
    for path in published_readmes(root):
        name = path.relative_to(root).as_posix()
        errors += [
            f"{name}: {problem}"
            for problem in publish_problems(path.read_text(encoding="utf-8"))
        ]
    readme = _read(root / "README.md")
    if readme is not None:
        warnings += budget_problems(readme)
    descriptions = manifest_descriptions(root)
    if len(set(descriptions.values())) > 1:
        listed = "; ".join(f"{path}: {text!r}" for path, text in descriptions.items())
        errors.append(
            f"the root manifests' descriptions differ (the README tagline uses the first): {listed}"
        )
    return errors, warnings


def publish_problems(text: str) -> list[str]:
    """
    Find what a registry page cannot show: relative links, diagrams and math.

    :param text: A README.
    :returns: One message per problem, with its line number.
    """
    problems: list[str] = []
    fence = ""
    for number, line in enumerate(text.splitlines(), start=1):
        opened = FENCE.match(line)
        if fence:
            if (
                opened
                and opened[1][0] == fence[0]
                and len(opened[1]) >= len(fence)
                and not opened[2].strip()
            ):
                fence = ""
            continue
        if opened and not (opened[1][0] == "`" and "`" in opened[2]):
            fence = opened[1]
            info = opened[2].strip()
            lang = info.split(None, 1)[0].lower() if info else ""
            if lang in {"mermaid", "math"}:
                problems.append(
                    f"line {number}: a {lang} block, which registries do not render"
                )
            continue
        if line.strip() == "$$":
            problems.append(
                f"line {number}: a math block, which registries do not render"
            )
        targets = [
            *MD_LINK.findall(_drop_code(line)),
            *REF_LINK.findall(line),
            *_html_targets(line),
        ]
        problems += [
            f"line {number}: relative link {target!r}; use an absolute https URL"
            for target in targets
            if not SAFE_LINK.match(target.split()[0])
        ]
    return problems


def budget_problems(text: str) -> list[str]:
    """
    Compare a README with the length and badge budgets.

    :param text: The root README.
    :returns: Warnings, if any.
    """
    warnings: list[str] = []
    lines = len(text.splitlines())
    if lines > MAX_LINES:
        warnings.append(
            f"README.md: {lines} lines; aim for 120-220 and keep it under {MAX_LINES}"
        )
    region = re.search(
        r"<!-- >>> hello-agentic:badges -->\n((?:.*\n)*?)<!-- <<< hello-agentic:badges -->",
        text,
    )
    count = len(re.findall(r"<img\b|!\[", region[1] if region else ""))
    if count > MAX_BADGES:
        warnings.append(f"README.md: {count} badges; keep it to {MAX_BADGES} or fewer")
    return warnings


# ------------------------------------------------------------------ helpers


def _crate(manifest: Path, publish: tuple[str, ...]) -> tuple[str, str, str] | None:
    """Read a crate's name, registry and kind (cli for a binary-only crate)."""
    cargo = _toml(manifest)
    package = cargo.get("package", {})
    if "name" not in package:
        return None
    published = "crates" in publish and package.get("publish", True) is not False
    binary = "bin" in cargo or (
        (manifest.parent / "src/main.rs").is_file()
        and not (manifest.parent / "src/lib.rs").is_file()
    )
    return package["name"], "crates" if published else "", "cli" if binary else "rust"


def _raw(project: Project, path: str) -> str:
    """Absolute URL of a repo file's raw contents (absolute already: unchanged)."""
    if SAFE_LINK.match(path):
        return path
    return f"https://raw.githubusercontent.com/{project.slug}/main/{path.removeprefix('./')}"


def _flush_cff_author(
    data: dict[str, Any], section: str, author: dict[str, str]
) -> None:
    """Append a pending CITATION.cff author entry to the active section."""
    if not author:
        return
    pref = data.get("preferred-citation")
    target = (
        pref.setdefault("authors", [])
        if section == "preferred-citation" and isinstance(pref, dict)
        else data["authors"]
    )
    target.append(_author(author))


def _cff_author_line(
    target: list[Any],
    stripped: str,
    indent: int,
    author: dict[str, str],
    state: tuple[int | None, int | None],
) -> tuple[dict[str, str], tuple[int | None, int | None]]:
    """Consume one indented line inside a CITATION.cff ``authors`` sequence."""
    item_indent, nested_indent = state
    if nested_indent is not None:
        if indent > nested_indent or (
            indent == nested_indent and stripped.startswith("- ")
        ):
            return author, (item_indent, nested_indent)
        nested_indent = None
    if item_indent is None:
        if not stripped.startswith("- "):
            return author, (item_indent, nested_indent)
        item_indent = indent
    if stripped.startswith("- ") and indent == item_indent:
        if author:
            target.append(_author(author))
            author = {}
        key, _, raw = stripped.removeprefix("- ").partition(":")
        val = _unquote(raw)
        if val:
            author[key.strip()] = val
        elif key.strip():
            nested_indent = indent + 2
        return author, (item_indent, nested_indent)
    if indent > item_indent:
        key, _, raw = stripped.partition(":")
        val = _unquote(raw)
        if val:
            author[key.strip()] = val
        elif key.strip():
            nested_indent = indent
    return author, (item_indent, nested_indent)


def _cff_pref_line(
    pref: dict[str, Any],
    stripped: str,
    indent: int,
    author: dict[str, str],
    state: tuple[str, int | None, int | None, int | None],
) -> tuple[str, int | None, int | None, int | None, dict[str, str]]:
    """Consume one indented line inside a CITATION.cff preferred-citation block."""
    subsection, pref_indent, item_indent, nested_indent = state
    if pref_indent is None:
        pref_indent = indent
    if indent > pref_indent or (
        subsection == "authors" and indent == pref_indent and stripped.startswith("- ")
    ):
        if subsection == "authors":
            author, (item_indent, nested_indent) = _cff_author_line(
                pref.setdefault("authors", []),
                stripped,
                indent,
                author,
                (item_indent, nested_indent),
            )
        return subsection, pref_indent, item_indent, nested_indent, author
    if author:
        pref.setdefault("authors", []).append(_author(author))
        author = {}
    item_indent = None
    nested_indent = None
    key, _, raw = stripped.partition(":")
    key, value = key.strip(), _unquote(raw)
    if key != "authors":
        if value:
            pref[key] = value
        return "", pref_indent, item_indent, nested_indent, author
    if value.startswith("["):
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError:
            parsed = []
        if isinstance(parsed, list):
            pref["authors"] = [
                _author(item) if isinstance(item, dict) else str(item)
                for item in parsed
            ]
    return "authors", pref_indent, item_indent, nested_indent, author


def _cff(text: str) -> dict[str, Any]:
    """Read the scalars, authors and preferred-citation of a CITATION.cff."""
    data: dict[str, Any] = {"authors": []}
    author: dict[str, str] = {}
    section, subsection = "", ""
    pref_indent: int | None = None
    item_indent: int | None = None
    nested_indent: int | None = None
    for line in [*text.splitlines(), "end:"]:
        stripped = line.lstrip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(line) - len(stripped)
        if indent == 0:
            _flush_cff_author(data, section, author)
            author, subsection = {}, ""
            pref_indent = None
            item_indent = None
            nested_indent = None
            key, _, raw = stripped.partition(":")
            section, value = key.strip(), _unquote(raw)
            if section == "preferred-citation":
                if value.startswith("{"):
                    try:
                        data[section] = _normalize_preferred(json.loads(value))
                    except json.JSONDecodeError:
                        data[section] = data.get(section, {"authors": []})
                else:
                    data[section] = data.get(section, {"authors": []})
            elif value:
                data[section] = value
        elif section == "authors":
            author, (item_indent, nested_indent) = _cff_author_line(
                data["authors"],
                stripped,
                indent,
                author,
                (item_indent, nested_indent),
            )
        elif section == "preferred-citation" and isinstance(
            data.get("preferred-citation"), dict
        ):
            pref_state = (subsection, pref_indent, item_indent, nested_indent)
            subsection, pref_indent, item_indent, nested_indent, author = (
                _cff_pref_line(
                    data["preferred-citation"],
                    stripped,
                    indent,
                    author,
                    pref_state,
                )
            )
    return data if len(data) > 1 or data["authors"] else {}


def _normalize_preferred(raw: Any) -> dict[str, Any]:
    """Normalize a JSON-encoded preferred-citation mapping."""
    if not isinstance(raw, dict):
        return {}
    normalized = dict(raw)
    if isinstance(raw.get("authors"), list):
        normalized["authors"] = [
            _author(item) if isinstance(item, dict) else str(item)
            for item in raw["authors"]
        ]
    return normalized


def _unquote(value: str) -> str:
    """Decode a YAML single- or double-quoted scalar, or return bare text."""
    stripped = value.strip()
    if len(stripped) >= 2 and stripped[0] == '"' and stripped[-1] == '"':  # noqa: PLR2004 - opening/closing quote
        try:
            decoded = json.loads(stripped)
        except json.JSONDecodeError:
            return stripped[1:-1]
        return decoded if isinstance(decoded, str) else stripped[1:-1]
    if len(stripped) >= 2 and stripped[0] == "'" and stripped[-1] == "'":  # noqa: PLR2004 - opening/closing quote
        return stripped[1:-1].replace("''", "'")
    return stripped


def _author(fields: dict[str, str]) -> str:
    """Format one CFF author as BibTeX: ``Family, Given``, or an entity's name."""
    if "family-names" in fields:
        given = fields.get("given-names", "")
        return f"{fields['family-names']}, {given}" if given else fields["family-names"]
    return fields.get("name", "")


def _match_year(text: str) -> str:
    """Extract the first 4-digit year from ``text``."""
    match = re.search(r"\b(19|20)\d\d\b", text)
    return match[0] if match else ""


def _year(cff: dict[str, Any], root: Path) -> str:
    """Find the release year in CITATION.cff, else the copyright year in NOTICE."""
    for text in (str(cff.get("date-released", "")), _read(root / "NOTICE") or ""):
        if year := _match_year(text):
            return year
    return ""


def _html_targets(line: str) -> list[str]:
    """Extract URLs from HTML href, src and comma-separated srcset attributes."""
    found: list[str] = []
    for attr, value in HTML_LINK.findall(line):
        if attr == "srcset":
            for part in value.split(","):
                if candidate := part.strip():
                    found.append(candidate.split()[0])
        else:
            found.append(value)
    return found


def _docs_site(project: Project) -> str:
    """Return the base URL for deep docs links, including ``/latest`` when versioned."""
    site = project.docs.rstrip("/")
    if site.endswith("/latest"):
        return site
    if "mike" in project.files or (
        "zensical.toml" in project.files and ".github.io/" in f"{site}/"
    ):
        return f"{site}/latest"
    return site


def _examples(project: Project) -> str:
    """Link the examples: the docs site's page, else the folder on GitHub."""
    if "zensical.toml" in project.files:
        return f"{_docs_site(project)}/examples/"
    return f"{project.repo}/tree/main/examples"


def _drop_code(line: str) -> str:
    """Remove inline code spans, whose brackets are not links."""
    return re.sub(r"`[^`]*`", "", line)


def _join(items: list[str]) -> str:
    """Join phrases as ``a, b and c``."""
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def _toml(path: Path) -> dict[str, Any]:
    """Parse a TOML file, or return an empty table when it is missing."""
    return tomllib.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def _json(path: Path) -> dict[str, Any]:
    """Parse a JSON object file, or return an empty object when it is missing."""
    if not path.is_file():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return data if isinstance(data, dict) else {}


def _read(path: Path) -> str | None:
    """Read a text file, or return None when it is missing."""
    return path.read_text(encoding="utf-8") if path.is_file() else None
