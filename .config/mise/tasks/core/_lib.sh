# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
# shellcheck shell=bash
#
# Shared helpers for the core file tasks. Sourced, never run: mise only runs
# executable files, and this one is not.
#
#   core_files <pathspec>...   tracked and untracked (not ignored) files that
#                              match, one per line, leaving out files that
#                              .gitattributes marks skip-checks. Honors:
#                                usage_files    explicit files from the task args
#                                CHANGED_ONLY=1 only files changed since CHANGED_BASE
#                                CHANGED_BASE   merge-base ref (default origin/main)
#   core_shell_files           shell scripts: *.sh, *.bash and file tasks whose
#                              shebang runs sh or bash
#   core_run <label> <cmd>...  run a command with a one-line label, or report a
#                              skip when the command has no files to work on
#   core_read <array> <cmd>... read a command's output lines into <array>
#   core_split_words <array> <str>
#                              split a shell-quoted string into <array> via Python shlex
#
# Bash 3.2 compatible (macOS /bin/bash): no mapfile, and arrays that may be
# empty expand as ${name[@]+"${name[@]}"} so `set -u` accepts them.

__core_check_var() {
	case "$1" in
		'' | [0-9]* | *[!A-Za-z0-9_]*)
			echo "${2:-core}: invalid variable name: $1" >&2
			return 2
			;;
	esac
}

core_read() {
	local __name=${1:?usage: core_read <array> <cmd>...} __line __out
	__core_check_var "$__name" core_read || return
	shift
	eval "$__name=()"
	# A plain substitution, not <(...): the command's exit status reaches the caller.
	__out=$("$@") || return
	[ -n "$__out" ] || return 0
	while IFS= read -r __line; do
		eval "$__name+=(\"\$__line\")"
	done <<<"$__out"
}

core_split_words() {
	local __name=${1:?usage: core_split_words <array> <string>} __raw=${2:-} __tmp __item
	__core_check_var "$__name" core_split_words || return
	eval "$__name=()"
	[ -n "$__raw" ] || return 0
	__tmp=$(mktemp) || return
	if ! {
		if command -v python3 >/dev/null 2>&1; then
			python3 - "$__raw"
		elif command -v python >/dev/null 2>&1; then
			python - "$__raw"
		else
			uv run --no-project --quiet python - "$__raw"
		fi
	} >"$__tmp" <<'PY'
import shlex
import sys

try:
    tokens = shlex.split(sys.argv[1])
except ValueError as error:
    sys.stderr.write(f"core_split_words: {error}\n")
    sys.exit(2)
for token in tokens:
    sys.stdout.buffer.write(token.encode("utf-8", "surrogateescape") + b"\0")
PY
	then
		rm -f "$__tmp"
		return 2
	fi
	while IFS= read -r -d '' __item; do
		eval "$__name+=(\"\$__item\")"
	done <"$__tmp"
	rm -f "$__tmp"
}

# git with paths printed as they are (non-ASCII names unquoted).
__core_git() {
	git -c core.quotepath=off "$@"
}

core_files() {
	local __cand __path
	__cand=$(__core_candidates "$@") || return
	[ -n "$__cand" ] || return 0
	while IFS= read -r __path; do
		if [ -f "$__path" ]; then printf '%s\n' "$__path"; fi
	done <<<"$__cand" | __core_unskipped
}

# Drop the files .gitattributes marks `skip-checks` (rendered snapshots, vendored
# code): formatters and linters never touch them.
__core_unskipped() {
	if git rev-parse --git-dir >/dev/null 2>&1; then
		local __attrs
		__attrs=$(__core_git check-attr --stdin skip-checks) || return
		[ -n "$__attrs" ] || return 0
		awk -F': skip-checks: ' '$2 != "set" && $2 != "true" { print $1 }' <<<"$__attrs"
	else
		cat
	fi
}

__core_candidates() {
	if [ -n "${usage_files:-}" ]; then
		# Explicit files win; keep only the ones the pathspecs match. mise passes
		# them shell-quoted in one string, so core_split_words splits them back.
		# A ./ prefix or a trailing / is dropped, '.' matches all files, and a folder stands for its files.
		local -a __files
		local __wanted="" __file __path __want __ls
		core_split_words __files "${usage_files}" || return
		for __file in ${__files[@]+"${__files[@]}"}; do
			while [ "${__file#./}" != "$__file" ]; do
				__file=${__file#./}
			done
			while [ "${__file%/}" != "$__file" ]; do
				__file=${__file%/}
			done
			[ -n "$__file" ] || __file=.
			__wanted+="${__file}"$'\n'
		done
		__ls=$(__core_git ls-files --cached --others --exclude-standard -- "$@") || return
		[ -n "$__ls" ] || return 0
		while IFS= read -r __path; do
			while IFS= read -r __want; do
				[ -n "$__want" ] || continue
				case "$__want" in
					.)
						printf '%s\n' "$__path"
						break
						;;
					*)
						case "$__path" in
							"$__want" | "$__want"/*)
								printf '%s\n' "$__path"
								break
								;;
						esac
						;;
				esac
			done <<<"$__wanted"
		done <<<"$__ls"
		return 0
	fi
	if [ "${CHANGED_ONLY:-0}" = "1" ]; then
		local base __changed
		base=$(git merge-base HEAD "${CHANGED_BASE:-origin/main}" 2>/dev/null \
			|| git rev-parse --verify --quiet HEAD 2>/dev/null || true)
		__changed=$(
			if [ -n "$base" ]; then
				__core_git diff --name-only --diff-filter=d "$base" -- "$@" || exit
			else
				__core_git ls-files --cached -- "$@" || exit # no commits yet: everything staged is new
			fi
			__core_git ls-files --others --exclude-standard -- "$@" || exit
		) || return
		[ -n "$__changed" ] || return 0
		printf '%s\n' "$__changed" | sort -u
		return
	fi
	__core_git ls-files --cached --others --exclude-standard -- "$@"
}

core_shell_files() {
	local __files __path
	__files=$(core_files '*.sh' '*.bash' '.config/mise/tasks/**') || return
	[ -n "$__files" ] || return 0
	while IFS= read -r __path; do
		case "$__path" in
			*.sh | *.bash) printf '%s\n' "$__path" ;;
			*) if head -n 1 "$__path" | grep -qE '^#!.*[/ ](ba)?sh( |$)'; then printf '%s\n' "$__path"; fi ;;
		esac
	done <<<"$__files"
}

core_run() {
	local label=$1 scope=${CORE_SCOPE:-}
	shift
	if [ -z "$scope" ]; then
		case "$0" in
			*/tasks/*/*)
				scope=${0##*/tasks/}
				scope=${scope%%/*}
				;;
			tasks/*/*)
				scope=${0#tasks/}
				scope=${scope%%/*}
				;;
			*)
				scope=core
				;;
		esac
	fi
	printf '%s\n' "-- ${scope}: ${label}"
	"$@"
}
