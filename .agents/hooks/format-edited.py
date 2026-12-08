# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict

"""
Agent hook: format the file an agent just edited (format_on_edit).

Providers call this after a file edit with a JSON event on stdin. The edited
path is read from the first key that holds one (Claude, Codex and Gemini:
``tool_input.file_path``; Copilot: ``toolArgs``; Antigravity:
``toolCall.args.TargetFile``, ``toolCall.args.AbsolutePath`` or ``toolCall.args.Path``; Cursor: ``file_path``), or from the command-line arguments, and passed to
``mise run format``, which runs only the formatter for that file's type.

The hook never blocks the agent: formatting problems are reported on stderr
and the exit code is always 0. With ``--antigravity`` it also prints the empty
JSON reply (``{}``) Antigravity expects on stdout. Standard library only.
"""

from __future__ import annotations

import contextlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Annotated, Any

__all__ = [
    "PATCH_FILE",
    "PATH_KEYS",
    "WRITERS",
    "edited_paths",
    "main",
    "project_root",
    "writes",
]

PATH_KEYS: Annotated[
    tuple[tuple[str, ...], ...],
    "Where each provider's hook event keeps the edited file's path.",
] = (
    ("tool_input", "file_path"),
    ("tool_input", "path"),
    ("tool_input", "filePath"),
    ("tool_input", "notebook_path"),
    ("tool_input", "target_file"),
    ("toolCall", "args", "TargetFile"),
    ("toolCall", "args", "AbsolutePath"),
    ("toolCall", "args", "Path"),
    ("file_path",),
    ("path",),
    ("filePath",),
    ("notebook_path",),
    ("target_file",),
)
WRITERS: Annotated[
    tuple[str, ...],
    "Words in a tool's name that mark it as one that writes files.",
] = ("edit", "write", "create", "replace", "patch", "move", "rename")
PATCH_FILE: Annotated[
    re.Pattern[str],
    "A file header of an apply_patch patch (Codex).",
] = re.compile(
    r"^\*\*\* (?:Add|Update) File: (.+)$|^\*\*\* Move to: (.+)$", re.MULTILINE
)


def main(argv: list[str]) -> int:
    """
    Format the edited files named by the hook event or the arguments.

    :param argv: Command-line arguments after the program name.
    :returns: Always 0, so the agent keeps going.
    """
    event: Any = {}
    if not sys.stdin.isatty():
        try:
            event = json.loads(sys.stdin.read() or "{}")
        except json.JSONDecodeError:
            event = {}
    antigravity = "--antigravity" in argv
    root = project_root(event)
    paths = (
        edited_paths(event, [arg for arg in argv if not arg.startswith("--")], root)
        if writes(event)
        else []
    )
    if paths:
        # ./ keeps a file named like a flag from reading as one.
        try:
            result = subprocess.run(
                ["mise", "run", "--quiet", "format", *(f"./{path}" for path in paths)],
                cwd=root,
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )
            if result.returncode:
                sys.stderr.write(result.stdout + result.stderr)
        except (OSError, subprocess.TimeoutExpired) as error:
            sys.stderr.write(f"format-edited: {error}\n")
    if antigravity:
        sys.stdout.write("{}\n")
    return 0


def writes(event: Any) -> bool:
    """
    Tell whether the event's tool may have written files.

    Providers without a matcher (Codex, Copilot) send every tool call, reads too.

    :param event: The decoded hook event.
    :returns: True when the tool's name marks it as a writer, or the event names no tool.
    """
    if not isinstance(event, dict):
        return False
    names = [event.get(key) for key in ("tool_name", "toolName")]
    call = event.get("toolCall")
    if isinstance(call, dict):
        names.append(call.get("name"))
    names = [name.lower() for name in names if isinstance(name, str) and name]
    return not names or any(word in name for name in names for word in WRITERS)


def _safe_resolve(path: Path) -> Path | None:
    """Resolve ``path``, returning ``None`` on OS or symlink-loop errors."""
    try:
        return path.resolve()
    except (OSError, RuntimeError):
        return None


def project_root(event: Any) -> Path:
    """
    Find the repo the agent works in, whatever folder the hook was started from.

    :param event: The decoded hook event.
    :returns: The git top level of ``CLAUDE_PROJECT_DIR`` when set, else of the
        event's ``cwd``, else of the current folder; that folder outside git.
    """
    start = Path.cwd()
    for value in (
        os.environ.get("CLAUDE_PROJECT_DIR"),
        event.get("cwd") if isinstance(event, dict) else None,
    ):
        if isinstance(value, str) and value and Path(value).is_dir():
            start = Path(value)
            break
    try:
        result = subprocess.run(
            ["git", "-C", str(start), "rev-parse", "--show-toplevel"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        top = result.stdout.strip() if result.returncode == 0 else ""
    except (OSError, subprocess.TimeoutExpired):
        top = ""
    target = Path(top or start)
    return _safe_resolve(target) or target


def _raw_candidates(event: Any, argv: list[str]) -> list[str]:
    """Extract raw candidate paths from ``argv`` and provider event payloads."""
    candidates = list(argv)
    # Copilot sends the tool's arguments as a JSON string.
    args = event.get("toolArgs") if isinstance(event, dict) else None
    if isinstance(args, str):
        with contextlib.suppress(json.JSONDecodeError):
            event = {**event, "tool_input": json.loads(args)}
    for keys in PATH_KEYS:
        value = event
        for key in keys:
            value = value.get(key) if isinstance(value, dict) else None
        if isinstance(value, str):
            candidates.append(value)
    # Codex's apply_patch names its files inside the patch text.
    tool_input = event.get("tool_input") if isinstance(event, dict) else None
    patch = tool_input.get("command") if isinstance(tool_input, dict) else None
    if isinstance(patch, list):
        patch = "\n".join(part for part in patch if isinstance(part, str))
    if isinstance(patch, str) and "*** Begin Patch" in patch:
        candidates += [a or b for a, b in PATCH_FILE.findall(patch)]
    return candidates


def edited_paths(event: Any, argv: list[str], root: Path | None = None) -> list[str]:
    """
    Collect the existing files an edit touched, relative to the repo root.

    :param event: The decoded hook event.
    :param argv: Paths given on the command line.
    :param root: The repo root, the current folder by default.
    :returns: Forward-slash paths that exist and lie inside the root.
    """
    resolved_root = _safe_resolve(root or Path.cwd())
    if resolved_root is None:
        return []
    # Relative paths start from the agent's working folder, which may be below the root.
    cwd = event.get("cwd") if isinstance(event, dict) else None
    base = (
        _safe_resolve(Path(cwd)) or resolved_root
        if isinstance(cwd, str) and cwd and Path(cwd).is_dir()
        else resolved_root
    )
    found: list[str] = []
    for candidate in _raw_candidates(event, argv):
        path = _safe_resolve(base / candidate.strip())
        if path is not None and path.is_file() and path.is_relative_to(resolved_root):
            relative = path.relative_to(resolved_root).as_posix()
            if relative not in found:
                found.append(relative)
    return found


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
