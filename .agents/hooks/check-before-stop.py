# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict

"""
Agent hook: run ``mise run check:fast`` when an agent stops, and report (check_before_stop).

Providers call this when the agent is about to finish, with a JSON event on
stdin. The hook is non-looping: when the checks fail it surfaces output per
provider contract:

- Claude, Codex and Gemini (``AfterAgent``) read ``{"systemMessage": ...}`` on stdout
  (exit code 0; Gemini also supports exit code 2 on stderr to retry).
- Cursor (``--cursor``) reads the message on stderr.
- Antigravity (``--antigravity``) reads ``{"decision": "stop", "reason": ...}``
  on stdout.
- Copilot (``--copilot``) reads ``{"decision": "block", "reason": ...}`` on stdout
  once per stop cycle (honoring ``stop_hook_active`` / ``stopHookActive``), or
  ``{}`` when checks pass or a stop retry is already active.

The checks run only when the agent finished its turn normally: a cancelled,
continuing, or failed run (Cursor ``status``, Antigravity ``continuationActive``
/ ``terminationReason``) stops at once. The exit code is always 0. The checks run
at the repo root, whatever folder the provider started the hook in. Standard
library only.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Annotated, Any

__all__ = ["SKIP_REASONS", "TAIL", "main"]

TAIL: Annotated[int, "How many characters of check output the agent is shown."] = 4000
SKIP_REASONS: Annotated[
    frozenset[str],
    "Cursor statuses and Antigravity termination reasons that skip the checks.",
] = frozenset(
    {
        "aborted",
        "error",
        "max_steps_exceeded",
        "canceled",
        "cancelled",
        "user_canceled",
        "max_invocations",
        "max_forced_invocations",
        "max_token_budget_exceeded",
        "terminal_step_type",
        "terminal_custom_hook",
        "injected_response",
    }
)


def main(argv: list[str]) -> int:
    """
    Run the fast checks and report a failure per provider stop contract.

    :param argv: Command-line arguments after the program name; ``--cursor``,
        ``--antigravity``, or ``--copilot`` selects that provider's reply format.
    :returns: Always 0.
    """
    event: Any = {}
    if not sys.stdin.isatty():
        try:
            event = json.loads(sys.stdin.read() or "{}")
        except json.JSONDecodeError:
            event = {}
    if not isinstance(event, dict):
        event = {}
    antigravity = "--antigravity" in argv
    copilot = "--copilot" in argv
    reason = ""
    stop_active = bool(
        event.get("stop_hook_active")
        or event.get("stopHookActive")
        or event.get("continuationActive")
    )
    if not (stop_active or _interrupted(event)):
        try:
            result = subprocess.run(
                ["mise", "run", "--quiet", "check:fast"],
                cwd=_root(event),
                capture_output=True,
                text=True,
                timeout=300,
                check=False,
            )
            if result.returncode:
                reason = (
                    "`mise run check:fast` failed; fix these before you commit:\n"
                    + (result.stdout + result.stderr)[-TAIL:]
                )
        except (OSError, subprocess.TimeoutExpired) as error:
            reason = f"`mise run check:fast` could not finish: {error}"
    if antigravity:
        reply: dict[str, str] = {"decision": "stop"}
        if reason:
            reply["reason"] = reason
        sys.stdout.write(json.dumps(reply) + "\n")
    elif copilot:
        reply = {"decision": "block", "reason": reason} if reason else {}
        sys.stdout.write(json.dumps(reply) + "\n")
    elif reason and "--cursor" in argv:
        sys.stderr.write(reason)
    elif reason:
        sys.stdout.write(json.dumps({"systemMessage": reason}) + "\n")
    return 0


def _interrupted(event: dict[str, Any]) -> bool:
    """Tell whether the run was cancelled or failed, so there is nothing to check."""
    for key in ("status", "terminationReason"):
        value = event.get(key)
        if isinstance(value, str) and value.lower() in SKIP_REASONS:
            return True
    return False


def _root(event: Any = None) -> Path:
    """Return the repo the agent works in: ``CLAUDE_PROJECT_DIR``, event ``cwd``, or current folder, at its git top level."""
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
    return Path(top) if top else start


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
