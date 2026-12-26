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
#   step_files <label> <regex> <command> [args]...
#       select_files <regex>, then step <label> with the command and the files
#       after it; nothing runs, and nothing prints, when no file is selected.
#       With the regex "shell", select_shell picks the files.
#   HELPER_SOURCES
#       The regex of the repo's own JavaScript and TypeScript: the task helpers,
#       the scripts and tests of .github/ and .mise/, and the root's own files.
#   select_files <regex>
#       Sets FILES to the files the task works on: git's tracked and new (not
#       ignored) files under PATHS, or only the files that differ from HEAD and
#       the new ones when CHANGED (what the commit hook checks); then the names the
#       extended regex matches, that exist, and that .gitattributes does not
#       mark skip-checks. Names are relative to the folder the task runs in,
#       and --changed lists only the changes inside it. In a project, paths
#       outside it are left out, and with none left it selects nothing.
#   any_changed
#       Succeeds when anything in the paths (or this folder) changed since the
#       last commit, deleted and new files included.
#   select_shell
#       Sets FILES to the shell scripts among them: *.sh, *.bash and the
#       extensionless tasks in any .mise/tasks/ or commands in a bin/ folder
#       with a sh or bash shebang.
#   test_level
#       Reads the level flag of the test verb into LEVEL, and what it selects:
#       TAGS (a Vitest tag expression), GREP and INVERT (Playwright tag regexes).
#       A run names one level: two level flags stop the task.
#   test_types
#       Reads --unit, --int and --e2e into UNIT, INT and E2E; none means all.
#   playwright_browsers
#       Sets BROWSERS to the browsers the level's browser tests run in.
#   playwright_install <browser>...
#       Installs those Playwright browsers, with their system libraries in CI.
#   playwright_run <project>...
#       The level's Playwright tests in the projects named, as one step.
#   vitest_run <tags> <argument>...
#       Runs the repo's Vitest over the tests the tag expression selects.
#   vitest_listed <tags> <argument>...
#       Sets LISTED to the tests the tag expression selects, one per line. Fails, printing what
#       Vitest said, when the listing itself fails: an empty list then means no test, never a
#       broken suite.

CHANGED=${usage_changed:-false}
PATHS=()
eval "PATHS=(${usage_paths:-})"
STATUS=0
FILES=()

# The block in the heading: "repo" for //:repo:lint, "web" for //apps/web:lint. A shared task a
# project's task runs, such as //:node:lint, keeps the project's name, so the heading says whose
# files it checks.
if [ -n "${TASK_BLOCK:-}" ]; then
	BLOCK=$TASK_BLOCK
else
	BLOCK=${MISE_TASK_NAME#//}
	BLOCK=${BLOCK#:}
	case "$BLOCK" in
		*/*:*) BLOCK=${BLOCK%:*} BLOCK=${BLOCK##*/} ;;
		*) BLOCK=${BLOCK%%:*} ;;
	esac
fi
export TASK_BLOCK=$BLOCK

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

# A project's task runs in the project's folder, and the root verb passes the paths typed there in
# full. Only the ones inside the project are its own: a folder that holds the project means all
# of it, and when every path is elsewhere there is nothing here to do.
OUTSIDE=false
if [ -n "${PATHS[*]:-}" ] && [ -n "${MISE_MONOREPO_ROOT:-}" ] && [ "$PWD" != "$MISE_MONOREPO_ROOT" ]; then
	inside=()
	for path in "${PATHS[@]}"; do
		full=$(cd "$path" 2>/dev/null && pwd) || full="$(cd "$(dirname "$path")" && pwd)/$(basename "$path")"
		# A folder that holds the project (the project's own folder too) is all of it.
		case "$PWD/" in
			"$full"/*) inside+=(.) ;;
			*) case "$full/" in "$PWD"/*) inside+=("$path") ;; esac ;;
		esac
	done
	PATHS=(${inside[@]+"${inside[@]}"})
	if [ -z "${PATHS[*]:-}" ]; then OUTSIDE=true; fi
	unset inside path full
fi

step() {
	local label=$1
	shift
	printf -- '-- %s: %s\n' "$BLOCK" "$label"
	"$@" || STATUS=1
}

# shellcheck disable=SC2034 # read by the tasks that source this file
HELPER_SOURCES='^((\.mise/(tasks|lib|tests)|\.github/(scripts|tests))/.*|[^/]+)\.[cm]?[jt]s$'

step_files() {
	local label=$1 pattern=$2
	shift 2
	if [ "$pattern" = "shell" ]; then select_shell; else select_files "$pattern"; fi
	if [ -n "${FILES[*]:-}" ]; then step "$label" "$@" "${FILES[@]}"; fi
}

select_files() {
	local pattern=$1 file
	FILES=()
	if [ "$OUTSIDE" = "true" ]; then return; fi
	while IFS= read -r file; do FILES+=("$file"); done < <(
		if [ "$CHANGED" = "true" ] && ! git rev-parse -q --verify HEAD >/dev/null; then
			# Before the first commit there is nothing to differ from: every file is new.
			git -c core.quotepath=off ls-files --cached --others --exclude-standard -- ${PATHS[@]+"${PATHS[@]}"}
		elif [ "$CHANGED" = "true" ]; then
			# Changed since the last commit, and new files not yet added.
			git -c core.quotepath=off diff --relative --name-only --diff-filter=d HEAD -- ${PATHS[@]+"${PATHS[@]}"}
			git -c core.quotepath=off ls-files --others --exclude-standard -- ${PATHS[@]+"${PATHS[@]}"}
		else
			git -c core.quotepath=off ls-files --cached --others --exclude-standard -- ${PATHS[@]+"${PATHS[@]}"}
		fi | { grep -E "$pattern" || true; } | sort -u | while IFS= read -r file; do
			if [ -f "$file" ]; then printf '%s\n' "$file"; fi
		done | git -c core.quotepath=off check-attr --stdin skip-checks \
			| awk -F': skip-checks: ' '$2 != "set" && $2 != "true" { print $1 }'
	)
}

# Whether anything here changed since the last commit, a deleted or new file included, whatever
# its kind: a check that reads the whole project (types, say) runs when any of it changed.
any_changed() {
	local where=(.)
	if [ -n "${PATHS[*]:-}" ]; then where=("${PATHS[@]}"); fi
	[ -n "$(git -c core.quotepath=off status --porcelain --untracked-files=all -- "${where[@]}")" ]
}

select_shell() {
	local file shell=()
	select_files '(\.(sh|bash)$|(^|/)\.mise/tasks/[^.]+$|(^|/)bin/[^./]+$)'
	for file in ${FILES[@]+"${FILES[@]}"}; do
		case "$file" in
			*.sh | *.bash) shell+=("$file") ;;
			*) if head -n 1 "$file" | grep -qE '^#!.*[/ ](ba)?sh( |$)'; then shell+=("$file"); fi ;;
		esac
	done
	FILES=(${shell[@]+"${shell[@]}"})
}

test_level() {
	local later='on_main || on_nightly || on_weekly' flag asked=()
	for flag in smoke sanity regression nightly weekly; do
		local value="usage_$flag"
		if [ "${!value:-false}" = "true" ]; then asked+=("--$flag"); fi
	done
	if [ "${#asked[@]}" -gt 1 ]; then
		echo "error: one level a run, not ${asked[*]}" >&2
		exit 2
	fi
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

# The browsers a level's browser tests run in, as BROWSERS: Chromium up to regression, and
# Firefox and WebKit as well from nightly.
playwright_browsers() {
	case "$LEVEL" in
		nightly | weekly) BROWSERS=(chromium firefox webkit) ;;
		*) BROWSERS=(chromium) ;;
	esac
}

# Installs the Playwright browsers named, with their system libraries in CI.
playwright_install() {
	local cmd=(playwright install "$@")
	if [ "${CI:-}" = "true" ]; then cmd+=(--with-deps); fi
	pnpm exec "${cmd[@]}"
}

# The level's Playwright tests in the projects named, as one step; with --changed, only the specs
# that changed or import a file that did.
playwright_run() {
	local cmd=(playwright test --pass-with-no-tests) project
	if [ -n "$GREP" ]; then cmd+=(--grep "$GREP"); fi
	if [ -n "$INVERT" ]; then cmd+=(--grep-invert "$INVERT"); fi
	for project in "$@"; do cmd+=("--project=$project"); done
	if [ "$CHANGED" = "true" ]; then cmd+=(--only-changed); fi
	step "e2e ($LEVEL: ${BROWSERS[*]})" pnpm exec "${cmd[@]}"
}

vitest_run() {
	local tags=$1
	shift
	if [ -n "$tags" ]; then set -- "$@" --tagsFilter "$tags"; fi
	if [ "$CHANGED" = "true" ]; then set -- "$@" --changed; fi
	pnpm exec vitest run --passWithNoTests "$@"
}

vitest_listed() {
	local tags=$1 said status=0
	shift
	if [ -n "$tags" ]; then set -- "$@" --tagsFilter "$tags"; fi
	said=$(mktemp)
	LISTED=$(pnpm exec vitest list "$@" 2>"$said") || status=$?
	if [ "$status" -ne 0 ]; then
		LISTED=""
		cat "$said" >&2
	fi
	rm -f "$said"
	return "$status"
}
