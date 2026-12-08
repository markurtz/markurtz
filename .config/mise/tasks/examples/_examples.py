# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
"""
The examples manifest and runner, shared by ``examples:gen``, ``example`` and ``test-examples``.

``examples/manifest.toml`` is the single source of truth: one
``[example.<topic>]`` table per folder under ``examples/``, over the shared
``[defaults]``. Every example is self-verifying: its entry point asserts its
own results and exits non-zero when they are wrong, so running it is the test.

The runner knows one command per surface:

- ``python``: ``examples/<topic>/main.py`` (or ``python/main.py`` for a topic
  with several surfaces), run with ``uv run``. With ``PYTHON_WHEEL`` set, the
  built wheel is installed first and the project is not synced back.
- ``rust``: the ``example-<topic>`` crate (``examples/<topic>/rust``, a member
  of the root workspace), or ``cargo run --example <topic>`` for an
  ``[[example]]`` entry in the root ``Cargo.toml`` (a Rust-first repo).
- ``ts``: the private ``examples/<topic>/ts`` pnpm package's ``start`` script.
- ``web``: the ``examples/<topic>/web`` package's ``check`` script (Playwright).
  Both build the wasm package first when ``crates/wasm/pkg`` is missing.
- ``cli``: the console transcript ``examples/<topic>/cli.md``: each ``$ command``
  in a ``console`` block runs and its standard output must match the lines below
  it (``...`` on a line of its own matches any lines).
- ``notebook``: ``examples/<topic>/notebook.py`` (a marimo notebook) as a script.

Compose ``services`` start first from ``examples/compose.yaml`` and stop after;
without Docker, or without the image they need, the example is skipped with a
note. ``network = true`` examples run only when asked (the weekly workflow), and
an example whose ``env`` keys are unset is skipped. Standard library only.
"""

from __future__ import annotations

import os
import re
import shlex
import shutil
import subprocess
import sys
import time
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Annotated, Any

__all__ = [
    "LEVELS",
    "STATUSES",
    "SURFACES",
    "Example",
    "Outcome",
    "check_transcript",
    "commands",
    "load",
    "problems",
    "run",
]

ROOT: Annotated[Path, "Repository root: mise runs file tasks from it."] = Path.cwd()
STATUSES: Annotated[tuple[str, ...], "Allowed example statuses."] = (
    "current",
    "legacy",
    "deprecated",
)
LEVELS: Annotated[tuple[str, ...], "Allowed example levels."] = (
    "beginner",
    "intermediate",
    "advanced",
)
SURFACES: Annotated[tuple[str, ...], "Allowed example surfaces."] = (
    "python",
    "rust",
    "ts",
    "web",
    "cli",
    "notebook",
)
DEFAULTS: Annotated[
    dict[str, Any],
    "Manifest defaults when [defaults] leaves a key out.",
] = {
    "status": "current",
    "level": "beginner",
    "timeout": 60,
    "services": [],
    "env": [],
    "network": False,
    "surfaces": ["python"],
    "blocks": [],
    "tags": [],
}
ELLIPSIS: Annotated[
    str, "A transcript line that matches any number of output lines."
] = "..."


@dataclass(frozen=True)
class Example:
    """One manifest entry, with the defaults applied."""

    topic: str
    title: str
    summary: str
    path: str
    status: str
    level: str
    timeout: int
    services: tuple[str, ...]
    env: tuple[str, ...]
    network: bool
    surfaces: tuple[str, ...]
    blocks: tuple[str, ...]
    tags: tuple[str, ...]

    @property
    def folder(self) -> Path:
        """The example's folder."""
        return ROOT / self.path


@dataclass
class Outcome:
    """What happened when one surface of one example ran."""

    topic: str
    surface: str
    status: str  # "ok", "failed" or "skipped"
    note: str = ""
    seconds: float = 0.0
    output: list[str] = field(default_factory=list)


def load(root: Path = ROOT) -> list[Example]:
    """
    Read ``examples/manifest.toml``.

    :param root: The repository root.
    :returns: The examples in manifest order; empty without a manifest.
    """
    path = root / "examples/manifest.toml"
    if not path.is_file():
        return []
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    defaults = DEFAULTS | data.get("defaults", {})
    out = []
    for topic, entry in data.get("example", {}).items():
        values = defaults | entry
        out.append(
            Example(
                topic=topic,
                title=str(values.get("title", topic)),
                summary=str(values.get("summary", "")),
                path=str(values.get("path", f"examples/{topic}")),
                status=str(values["status"]),
                level=str(values["level"]),
                timeout=int(values["timeout"]),
                services=tuple(values["services"]),
                env=tuple(values["env"]),
                network=bool(values["network"]),
                surfaces=tuple(values["surfaces"]),
                blocks=tuple(values["blocks"]),
                tags=tuple(values["tags"]),
            )
        )
    return out


def problems(examples: list[Example], root: Path = ROOT) -> list[str]:
    """
    Check the manifest against the folders.

    Every topic folder needs an entry, every entry a folder with each surface's
    entry point, and every value must be allowed.

    :param examples: The loaded manifest.
    :param root: The repository root.
    :returns: One line per problem; empty when the manifest is sound.
    """
    found = []
    folders = (
        {
            path.name
            for path in (root / "examples").iterdir()
            if path.is_dir()
            and not path.name.startswith((".", "_"))
            and any(p.is_file() for p in path.rglob("*"))
        }
        if (root / "examples").is_dir()
        else set()
    )
    folders -= {"target", "node_modules"}
    topics = {
        example.topic
        for example in examples
        if example.path == f"examples/{example.topic}"
    }
    for name in sorted(folders - topics):
        found.append(
            f"examples/{name}/ has no [example.{name}] entry in examples/manifest.toml"
        )
    for example in examples:
        if not example.folder.is_dir():
            found.append(f"[example.{example.topic}]: {example.path}/ does not exist")
            continue
        if example.status not in STATUSES:
            found.append(
                f"[example.{example.topic}]: status {example.status!r} is not one of {', '.join(STATUSES)}"
            )
        if example.level not in LEVELS:
            found.append(
                f"[example.{example.topic}]: level {example.level!r} is not one of {', '.join(LEVELS)}"
            )
        if not example.summary:
            found.append(f"[example.{example.topic}]: summary is empty")
        if not (example.folder / "README.md").is_file():
            found.append(
                f"[example.{example.topic}]: {example.path}/README.md is missing"
            )
        for surface in example.surfaces:
            if surface not in SURFACES:
                found.append(
                    f"[example.{example.topic}]: surface {surface!r} is not one of {', '.join(SURFACES)}"
                )
            elif entry_point(example, surface, root) is None:
                found.append(
                    f"[example.{example.topic}]: no entry point for the {surface} surface"
                )
    return found


def entry_point(example: Example, surface: str, root: Path = ROOT) -> Path | None:
    """
    Find the file that starts one surface of an example.

    :param example: The example.
    :param surface: One of :data:`SURFACES`.
    :param root: The repository root.
    :returns: The entry point, or None when the example has none for the surface.
    """
    folder = root / example.path
    candidates = {
        "python": [folder / "main.py", folder / "python/main.py"],
        "rust": [
            folder / "rust/Cargo.toml",
            folder / "main.rs",
            folder / "rust/main.rs",
        ],
        "ts": [folder / "ts/package.json"],
        "web": [folder / "web/package.json"],
        "cli": [folder / "cli.md"],
        "notebook": [folder / "notebook.py"],
    }.get(surface, [])
    return next((path for path in candidates if path.is_file()), None)


def commands(example: Example, surface: str, root: Path = ROOT) -> list[list[str]]:
    """
    Build the commands that run one surface of an example.

    :param example: The example.
    :param surface: One of :data:`SURFACES`; ``cli`` has no command (see :func:`check_transcript`).
    :param root: The repository root.
    :returns: The commands, in order.
    """
    entry = entry_point(example, surface, root)
    if entry is None:
        return []
    relative = entry.relative_to(root).as_posix()
    uv_run = [
        "uv",
        "run",
        "--quiet",
        *(["--all-packages"] if _is_uv_workspace(root) else []),
        *(["--no-sync"] if os.environ.get("PYTHON_WHEEL") else []),
    ]
    if surface == "python":
        return [[*uv_run, "python", relative]]
    if surface == "notebook":
        return [[*uv_run, "python", relative]]
    if surface == "rust":
        if entry.name == "Cargo.toml":
            return [
                [
                    "cargo",
                    "run",
                    "--quiet",
                    "--locked",
                    "-p",
                    f"example-{example.topic}",
                ]
            ]
        return [["cargo", "run", "--quiet", "--locked", "--example", example.topic]]
    if surface in {"ts", "web"}:
        script = "start" if surface == "ts" else "check"
        build = (
            []
            if (
                (root / "crates/wasm/pkg/index_bg.wasm").is_file()
                and (root / "crates/wasm/pkg/index.js").is_file()
                and (root / "crates/wasm/pkg/node.js").is_file()
            )
            else [["mise", "run", "--quiet", "wasm:pkg"]]
        )
        return [
            *build,
            [
                "pnpm",
                "--silent",
                "--dir",
                entry.parent.relative_to(root).as_posix(),
                "run",
                script,
            ],
        ]
    return []


def check_transcript(
    path: Path, env: dict[str, str], *, timeout: int = 60
) -> list[str]:
    """
    Run every ``$ command`` in a Markdown console transcript and compare its output.

    :param path: The transcript (``cli.md``).
    :param env: The environment for the commands.
    :param timeout: Per-command timeout in seconds.
    :returns: One line per mismatch; empty when every command exited 0 and matched.
    """
    errors: list[str] = []
    for line_no, command, expected in _transcript_steps(
        path.read_text(encoding="utf-8")
    ):
        try:
            result = subprocess.run(
                command,
                shell=True,
                cwd=ROOT,
                env=env,
                capture_output=True,
                text=True,
                timeout=timeout,
                check=False,
            )
        except subprocess.TimeoutExpired:
            errors.append(
                f"{path.relative_to(ROOT)}:{line_no}: `{command}` timed out after {timeout}s"
            )
            continue
        if result.returncode != 0:
            errors.append(
                f"{path.relative_to(ROOT)}:{line_no}: `{command}` exited {result.returncode}"
            )
            errors += [f"  stderr: {line}" for line in result.stderr.splitlines()[-10:]]
            continue
        actual = result.stdout.rstrip("\n").splitlines()
        if not _matches(expected, [line.rstrip() for line in actual]):
            errors.append(f"{path.relative_to(ROOT)}:{line_no}: `{command}` printed:")
            errors += [f"    {line}" for line in actual] or ["    (nothing)"]
            errors.append("  expected:")
            errors += [f"    {line}" for line in expected] or ["    (nothing)"]
            errors += [f"  stderr: {line}" for line in result.stderr.splitlines()[-10:]]
    return errors


def run(example: Example, surface: str, *, network: bool) -> Outcome:
    """
    Run one surface of an example, starting its services first.

    :param example: The example.
    :param surface: The surface to run.
    :param network: Whether ``network = true`` examples may run.
    :returns: The outcome.
    """
    outcome = Outcome(example.topic, surface, "ok")
    if example.network and not network:
        return _skip(outcome, "needs the network (weekly run, or `mise run example`)")
    missing = [key for key in example.env if not os.environ.get(key)]
    if missing:
        return _skip(outcome, f"{', '.join(missing)} not set")
    tools = {
        "python": "uv",
        "notebook": "uv",
        "rust": "cargo",
        "ts": "pnpm",
        "web": "pnpm",
        "cli": "sh",
    }
    if not shutil.which(tools.get(surface, "uv")):
        return _skip(outcome, f"{tools[surface]} is not installed")
    started = time.monotonic()
    if example.services:
        state, note = _services_up(example)
        if state == "skip":
            return _skip(outcome, note)
        if state == "fail":
            outcome.status, outcome.note = "failed", note
            return outcome
    try:
        env = os.environ | {"PYTHONUNBUFFERED": "1"}
        if env.get("PYTHON_WHEEL"):
            env["UV_NO_SYNC"] = "1"
        try:
            _install_wheel(env)
        except (FileNotFoundError, RuntimeError, subprocess.SubprocessError) as error:
            outcome.status, outcome.note = "failed", str(error)
            return outcome
        if surface == "cli":
            entry = entry_point(example, surface)
            errors = (
                check_transcript(entry, env, timeout=example.timeout)
                if entry
                else ["no cli.md"]
            )
            if errors:
                outcome.status, outcome.output = "failed", errors
        else:
            for command in commands(example, surface):
                try:
                    result = subprocess.run(
                        command,
                        cwd=ROOT,
                        env=env,
                        capture_output=True,
                        text=True,
                        timeout=example.timeout,
                        check=False,
                    )
                except subprocess.TimeoutExpired:
                    outcome.status, outcome.note = (
                        "failed",
                        f"timed out after {example.timeout}s",
                    )
                    break
                if result.returncode != 0:
                    outcome.status = "failed"
                    outcome.note = f"`{shlex.join(command)}` exited {result.returncode}"
                    outcome.output = (result.stdout + result.stderr).splitlines()[-40:]
                    break
    finally:
        if example.services:
            _compose("down", "--remove-orphans")
    outcome.seconds = time.monotonic() - started
    return outcome


def main(argv: list[str], *, all_examples: bool) -> int:
    """
    Run the ``example`` task (one topic) or the ``test-examples`` task (every example).

    :param argv: The task arguments.
    :param all_examples: True for ``test-examples`` (every example), False for one topic.
    :returns: The exit code.
    """
    network = os.environ.get("usage_network", "false") == "true" or "--network" in argv
    surface = os.environ.get("usage_surface") or _option(argv, "--surface")
    if surface and surface not in SURFACES:
        print(
            f"examples: unknown surface {surface!r}; choose one of: {', '.join(SURFACES)}",
            file=sys.stderr,
        )
        return 1
    examples = load()
    found = problems(examples)
    if found:
        print("\n".join(f"examples: {line}" for line in found), file=sys.stderr)
        return 1
    if all_examples:
        chosen = examples
    else:
        topic = os.environ.get("usage_topic") or next(
            (arg for arg in argv if not arg.startswith("-") and arg != surface), ""
        )
        chosen = [example for example in examples if example.topic == topic]
        if not chosen:
            print(
                f"example: no example {topic!r}; choose one of: {', '.join(e.topic for e in examples) or 'none yet'}",
                file=sys.stderr,
            )
            return 1
        network = True
    if not chosen:
        print("-- examples: none yet (add one with the add-example skill)")
        return 0
    outcomes = [
        run(example, name, network=network)
        for example in chosen
        for name in example.surfaces
        if not surface or name == surface
    ]
    for outcome in outcomes:
        label = f"{outcome.topic} ({outcome.surface})"
        if outcome.status == "skipped":
            print(f"-- examples: {label} skipped: {outcome.note}")
        elif outcome.status == "ok":
            print(f"-- examples: {label} ok in {outcome.seconds:.1f}s")
        else:
            print(f"-- examples: {label} FAILED {outcome.note}", file=sys.stderr)
            print("\n".join(f"   {line}" for line in outcome.output), file=sys.stderr)
    failed = [outcome for outcome in outcomes if outcome.status == "failed"]
    return 1 if failed else 0


def _transcript_steps(text: str) -> list[tuple[int, str, list[str]]]:
    """Split ``console`` blocks into (line number, command, expected output) steps."""
    steps: list[tuple[int, str, list[str]]] = []
    inside = False
    for number, line in enumerate(text.splitlines(), start=1):
        if not inside and re.match(r"^```console\s*$", line):
            inside = True
            continue
        if inside and line.startswith("```"):
            inside = False
            continue
        if not inside:
            continue
        if line.startswith("$ "):
            steps.append((number, line[2:], []))
        elif steps:
            steps[-1][2].append(line.rstrip())
    return steps


def _is_uv_workspace(root: Path) -> bool:
    """Return True when ``root`` uses a uv workspace."""
    if (root / "packages/python/pyproject.toml").is_file():
        return True
    pyproject = root / "pyproject.toml"
    if not pyproject.is_file():
        return False
    try:
        data = tomllib.loads(pyproject.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError:
        return False
    return "workspace" in data.get("tool", {}).get("uv", {})


def _matches(expected: list[str], actual: list[str]) -> bool:
    """Compare output lines, with ``...`` matching any run of lines."""
    ei = ai = 0
    star_ei = -1
    star_ai = 0
    while ai < len(actual):
        if ei < len(expected) and expected[ei] == ELLIPSIS:
            star_ei = ei
            star_ai = ai
            ei += 1
        elif ei < len(expected) and expected[ei] == actual[ai]:
            ei += 1
            ai += 1
        elif star_ei != -1:
            ei = star_ei + 1
            star_ai += 1
            ai = star_ai
        else:
            return False
    while ei < len(expected) and expected[ei] == ELLIPSIS:
        ei += 1
    return ei == len(expected)


def _install_wheel(env: dict[str, str]) -> None:
    """With PYTHON_WHEEL set, run the examples against the built wheel, as python:test-e2e does."""
    wheel = env.get("PYTHON_WHEEL")
    if not wheel:
        return
    if not Path(wheel).is_file():
        raise FileNotFoundError(f"PYTHON_WHEEL does not exist: {wheel}")
    if not shutil.which("uv"):
        raise RuntimeError("PYTHON_WHEEL is set, but uv is not installed")
    subprocess.run(
        ["uv", "pip", "install", "--quiet", "--reinstall", "--no-deps", wheel],
        cwd=ROOT,
        check=True,
    )


def _services_up(example: Example) -> tuple[str, str]:
    """Start the example's compose services: ("", "") when they run, else ("skip" or "fail", why)."""
    compose = ROOT / "examples/compose.yaml"
    if not compose.is_file():
        return "fail", "examples/compose.yaml is missing"
    if (
        not shutil.which("docker")
        or subprocess.run(
            ["docker", "info"], capture_output=True, check=False
        ).returncode
        != 0
    ):
        return "skip", "needs Docker for its services"
    images = subprocess.run(
        [
            "docker",
            "compose",
            "-f",
            str(compose),
            "config",
            "--images",
            *example.services,
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if images.returncode != 0:
        return "fail", f"docker compose config failed: {images.stderr.strip()[-300:]}"
    for image in images.stdout.split():
        if (
            subprocess.run(
                ["docker", "image", "inspect", image], capture_output=True, check=False
            ).returncode
            != 0
        ):
            return "skip", f"{image} is not built (run mise run oci:build)"
    result = _compose("up", "--detach", "--wait", *example.services)
    if result.returncode != 0:
        _compose("down", "--remove-orphans")
        return "fail", f"services failed to start: {result.stderr.strip()[-300:]}"
    return "", ""


def _compose(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["docker", "compose", "-f", str(ROOT / "examples/compose.yaml"), *args],
        capture_output=True,
        text=True,
        check=False,
    )


def _skip(outcome: Outcome, note: str) -> Outcome:
    outcome.status, outcome.note = "skipped", note
    return outcome


def _option(argv: list[str], name: str) -> str:
    if name in argv and argv.index(name) + 1 < len(argv):
        return argv[argv.index(name) + 1]
    return ""
