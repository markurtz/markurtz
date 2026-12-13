# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# Runs a root verb: `bash .mise/lib/verb.sh <verb>` from its run line in config.toml. Not a
# task; mise does not list it. Bash 3.2 compatible.
#
# It runs the verb of every project in turn, each in its own folder: the projects' own
# (//apps/web:lint, //packages/tokens:lint, ...) and the repo's (//:repo:lint), never the root's
# own //:lint, which is this. Only this runs a verb everywhere: mise's //...:<verb> would include
# the root's verb, which would run every project again, without end.
#
# --block names a project by its folder's name (web, tokens, infra), the repo's own checks
# (repo), or a group: packages is every project in packages/. Each task gets the verb's own
# flags, rebuilt from mise's usage_* variables, and its paths after `--`, made full, since each
# runs in its own folder. Every task of a verb declares the same flags and ignores the ones that
# do not apply to it. A failing project does not stop the next, so one run reports every
# problem; the verb fails if any did.
set -uo pipefail

verb=${1:?usage: verb.sh <verb>}

blocks=()
eval "blocks=(${usage_block:-})"

# Every visible task for the verb, as "<block> <group> <task>": //apps/web:lint is
# "web apps //apps/web:lint", //:repo:lint is "repo repo //:repo:lint".
listing() {
	mise tasks ls --all --no-header | awk -v verb="$verb" '
		$1 ~ ("^//[^:]+:" verb "$") {
			path = substr($1, 3, length($1) - length(verb) - 3)
			n = split(path, parts, "/")
			print parts[n], parts[1], $1
		}
		$1 == ("//:repo:" verb) { print "repo", "repo", $1 }'
}

tasks=()
while read -r block group task; do
	if [ -z "${blocks[*]:-}" ]; then
		tasks+=("$task")
		continue
	fi
	for name in "${blocks[@]}"; do
		if [ "$name" = "$block" ] || [ "$name" = "$group" ]; then tasks+=("$task"); fi
	done
done < <(listing)

# usage_sarif_dir=out → --sarif-dir out; usage_check=true → --check.
args=()
while IFS='=' read -r name value; do
	case "$name" in
		usage_block | usage_paths) ;;
		*)
			flag=--$(printf '%s' "${name#usage_}" | tr _ -)
			case "$value" in
				true) args+=("$flag") ;;
				false | "") ;;
				*) args+=("$flag" "$value") ;;
			esac
			;;
	esac
done < <(env | grep '^usage_' | sort)

# Each project runs in its own folder, so a path typed here goes on in full.
paths=()
if [ -n "${usage_paths+set}" ]; then
	eval "paths=(${usage_paths})"
	full=()
	for path in ${paths[@]+"${paths[@]}"}; do
		case "$path" in
			/* | -*) full+=("$path") ;;
			*) full+=("$PWD/$path") ;;
		esac
	done
	paths=(-- ${full[@]+"${full[@]}"})
fi

status=0
for task in ${tasks[@]+"${tasks[@]}"}; do
	mise run --quiet "$task" ${args[@]+"${args[@]}"} ${paths[@]+"${paths[@]}"} || status=1
done
exit "$status"
