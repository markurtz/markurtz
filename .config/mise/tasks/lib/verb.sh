# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# Runs a root verb: `bash .config/mise/tasks/lib/verb.sh <verb>` from its run line
# in config.toml. Not a task; mise does not list it. Bash 3.2 compatible.
#
# It runs <block>:<verb> for each block in turn: the blocks --block names, or
# every block with a visible <verb> task (repo and the apps; toolchains are
# hidden, and run only when named or called by an app). Each block task gets the
# verb's own flags, rebuilt from mise's usage_* variables, and its paths after
# `--`; every block task of a verb declares the same flags and ignores the ones
# that do not apply to it. A failing block does not stop the next, so one run
# reports every problem; the verb fails if any block did.
set -uo pipefail

verb=${1:?usage: verb.sh <verb>}

blocks=()
eval "blocks=(${usage_block:-})"
if [ -z "${blocks[*]:-}" ]; then
	while IFS= read -r task; do blocks+=("${task%%:*}"); done < <(
		mise tasks ls --no-header | awk -v verb="$verb" '$1 ~ (":" verb "$") { print $1 }'
	)
fi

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

paths=()
if [ -n "${usage_paths+set}" ]; then
	eval "paths=(${usage_paths})"
	paths=(-- ${paths[@]+"${paths[@]}"})
fi

status=0
for block in ${blocks[@]+"${blocks[@]}"}; do
	mise run --quiet "$block:$verb" ${args[@]+"${args[@]}"} ${paths[@]+"${paths[@]}"} || status=1
done
exit "$status"
