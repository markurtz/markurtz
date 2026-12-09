# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# Sourced by the block tasks, never run. Bash 3.2 compatible (macOS /bin/bash).
#
#   files_select <regex> <changed> [paths]...
#       Prints the files a task works on, one per line: git's tracked and new
#       (not ignored) files under the paths, or every such file with no paths.
#       With changed=true, only tracked files that differ from HEAD, staged or
#       not, so the commit hook checks what is being committed. Keeps the names
#       the extended regex matches, that exist, and that .gitattributes does not
#       mark skip-checks.
#   files_run <scope> <label> <cmd>...
#       Prints "-- <scope>: <label>" and runs the command.

files_select() {
  local pattern=$1 changed=$2
  shift 2
  {
    if [ "$changed" = "true" ]; then
      git -c core.quotepath=off diff --name-only --diff-filter=d HEAD -- "$@"
    else
      git -c core.quotepath=off ls-files --cached --others --exclude-standard -- "$@"
    fi
  } | { grep -E "$pattern" || true; } | sort -u | while IFS= read -r file; do
    if [ -f "$file" ]; then printf '%s\n' "$file"; fi
  done | git -c core.quotepath=off check-attr --stdin skip-checks |
    awk -F': skip-checks: ' '$2 != "set" && $2 != "true" { print $1 }'
}

files_run() {
  local scope=$1 label=$2
  shift 2
  printf '%s\n' "-- ${scope}: ${label}"
  "$@"
}
