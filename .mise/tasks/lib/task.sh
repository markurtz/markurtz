# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
# A library: its globals and functions are used by the tasks that source it.
# shellcheck disable=SC2034,SC2329
#
# Helpers for the bash block tasks. Sourced, never run; mise does not list it.
# Bash 3.2 compatible, for macOS's /bin/bash.
#
# Sourcing it reads the task's usage values into:
#   CHANGED   "true" when --changed was given
#   PATHS     the [paths]... arguments, as an array
#   STATUS    0; `step` sets it to 1 when a step fails
#
#   step <label> <command>...
#       Prints "-- <block>: <label>" and runs the command. A failure sets STATUS
#       and the task goes on, so one run reports every problem; end the task
#       with `exit "$STATUS"`.
#   select_files <regex>
#       Sets FILES to the files the task works on: git's tracked and new (not
#       ignored) files under PATHS, or only the tracked files that differ from
#       HEAD when CHANGED (what the commit hook checks); then the names the
#       extended regex matches, that exist, and that .gitattributes does not
#       mark skip-checks. Names are relative to the folder the task runs in,
#       and --changed lists only the changes inside it.
#   select_shell
#       Sets FILES to the shell scripts among them: *.sh, *.bash and the
#       extensionless tasks with a sh or bash shebang.
#   test_level
#       Reads the level flags of the test verb into LEVEL, and what it selects:
#       TAGS (a Vitest tag expression), GREP and INVERT (Playwright tag regexes).
#   test_types
#       Reads --unit, --int and --e2e into UNIT, INT and E2E; none means all.
#   vitest_run <tags> <argument>...
#       Runs the repo's Vitest over the tests the tag expression selects.

CHANGED=${usage_changed:-false}
PATHS=()
eval "PATHS=(${usage_paths:-})"
STATUS=0
FILES=()

# The block in the heading: "repo" for repo:lint.
BLOCK=${MISE_TASK_NAME%%:*}

# A path that starts with a dash is a mistyped flag, and a path that doesn't exist checks nothing:
# both would let the task pass without looking at anything, so both stop it here.
for path in ${PATHS[@]+"${PATHS[@]}"}; do
	case "$path" in
		-*)
			echo "$BLOCK: unknown flag $path" >&2
			exit 2
			;;
	esac
	if [ ! -e "$path" ]; then
		echo "$BLOCK: no such file or folder: $path" >&2
		exit 2
	fi
done
unset path

step() {
	local label=$1
	shift
	printf -- '-- %s: %s\n' "$BLOCK" "$label"
	"$@" || STATUS=1
}

select_files() {
	local pattern=$1 file
	FILES=()
	while IFS= read -r file; do FILES+=("$file"); done < <(
		if [ "$CHANGED" = "true" ]; then
			git -c core.quotepath=off diff --relative --name-only --diff-filter=d HEAD -- ${PATHS[@]+"${PATHS[@]}"}
		else
			git -c core.quotepath=off ls-files --cached --others --exclude-standard -- ${PATHS[@]+"${PATHS[@]}"}
		fi | { grep -E "$pattern" || true; } | sort -u | while IFS= read -r file; do
			if [ -f "$file" ]; then printf '%s\n' "$file"; fi
		done | git -c core.quotepath=off check-attr --stdin skip-checks \
			| awk -F': skip-checks: ' '$2 != "set" && $2 != "true" { print $1 }'
	)
}

select_shell() {
	local file shell=()
	select_files '(\.(sh|bash)$|^\.mise/tasks/[^.]+$)'
	for file in ${FILES[@]+"${FILES[@]}"}; do
		case "$file" in
			*.sh | *.bash) shell+=("$file") ;;
			*) if head -n 1 "$file" | grep -qE '^#!.*[/ ](ba)?sh( |$)'; then shell+=("$file"); fi ;;
		esac
	done
	FILES=(${shell[@]+"${shell[@]}"})
}

test_level() {
	local later='on_main || on_nightly || on_weekly'
	if [ "${usage_smoke:-false}" = "true" ]; then
		LEVEL=smoke
		TAGS="smoke && !($later)" GREP='@smoke' INVERT='@on_(main|nightly|weekly)'
	elif [ "${usage_weekly:-false}" = "true" ]; then
		LEVEL=weekly TAGS='' GREP='' INVERT=''
	elif [ "${usage_nightly:-false}" = "true" ]; then
		LEVEL=nightly TAGS='!on_weekly' GREP='' INVERT='@on_weekly'
	elif [ "${usage_regression:-false}" = "true" ]; then
		LEVEL=regression TAGS='!(on_nightly || on_weekly)' GREP='' INVERT='@on_(nightly|weekly)'
	else
		LEVEL=sanity
		TAGS="(smoke || sanity || on_pr) && !($later)" GREP='@(smoke|sanity|on_pr)' INVERT='@on_(main|nightly|weekly)'
	fi
}

test_types() {
	UNIT=${usage_unit:-false} INT=${usage_int:-false} E2E=${usage_e2e:-false}
	if [ "$UNIT$INT$E2E" = "falsefalsefalse" ]; then UNIT=true INT=true E2E=true; fi
}

vitest_run() {
	local tags=$1
	shift
	if [ -n "$tags" ]; then set -- "$@" --tagsFilter "$tags"; fi
	if [ "$CHANGED" = "true" ]; then set -- "$@" --changed; fi
	pnpm exec vitest run --passWithNoTests "$@"
}
