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

# serve runs a server in the foreground, until it is stopped: with no --block it serves the
# site, rather than every project's server, each waiting on the one before.
if [ "$verb" = serve ] && [ -z "${blocks[*]:-}" ]; then blocks=(web); fi

# Every visible task, as "<block> <group> <task> <verb>": //apps/web:lint is
# "web apps //apps/web:lint lint", //:repo:lint is "repo repo //:repo:lint lint".
listing() {
	mise tasks ls --all --no-header | awk '
		$1 ~ /^\/\/[^:]+:[^:]+$/ {
			at = index(substr($1, 3), ":")
			path = substr($1, 3, at - 1)
			n = split(path, parts, "/")
			print parts[n], parts[1], $1, substr($1, at + 3)
		}
		$1 ~ /^\/\/:repo:[^:]+$/ { print "repo", "repo", $1, substr($1, 9) }'
}

tasks=()
known=" "
ran=" "
while read -r block group task task_verb; do
	known="$known$block $group "
	if [ "$task_verb" != "$verb" ]; then continue; fi
	if [ -z "${blocks[*]:-}" ]; then
		tasks+=("$task")
		continue
	fi
	# Once, however many of the names (a project and its group, say) take it in.
	for name in "${blocks[@]}"; do
		if [ "$name" = "$block" ] || [ "$name" = "$group" ]; then
			tasks+=("$task")
			ran="$ran$block $group "
			break
		fi
	done
done < <(listing)

# A --block no project is named fails, rather than running nothing and passing.
for name in ${blocks[@]+"${blocks[@]}"}; do
	case "$known" in
		*" $name "*) ;;
		*)
			# shellcheck disable=SC2086 # $known splits into its names
			echo "error: --block $name names no project; one of:$(printf '%s\n' $known | sort -u | tr '\n' ' ' | sed 's/^/ /; s/ $//')" >&2
			exit 2
			;;
	esac
done

# A --block with no task for this verb fails too, rather than doing nothing and passing.
for name in ${blocks[@]+"${blocks[@]}"}; do
	case "$ran" in
		*" $name "*) ;;
		*)
			hint=""
			if [ "$name" = manage ] && [ "$verb" = serve ]; then hint=": the Site manager starts with \`manage\`"; fi
			echo "error: --block $name has no $verb task$hint" >&2
			exit 2
			;;
	esac
done

# usage_sarif_dir=out → --sarif-dir <full path of out>, since each project runs in its own
# folder and the reports belong where the verb was typed; usage_check=true → --check.
args=()
while IFS='=' read -r name value; do
	case "$name" in
		usage_block | usage_paths) ;;
		*)
			flag=--$(printf '%s' "${name#usage_}" | tr _ -)
			case "$flag=$value" in
				--sarif-dir=/*) args+=("$flag" "$value") ;;
				--sarif-dir=?*) args+=("$flag" "$PWD/$value") ;;
				*=true) args+=("$flag") ;;
				*=false | *=) ;;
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

# Every TypeScript project's setup installs the one shared workspace (//:node:setup): the first
# does it, and the rest see its mark and skip it, so one setup runs pnpm once.
if [ "$verb" = setup ]; then
	NODE_SETUP_ONCE="${TMPDIR:-/tmp}/markurtz-node-setup.$$"
	export NODE_SETUP_ONCE
	trap 'rm -f "$NODE_SETUP_ONCE"' EXIT
fi

status=0
# Servers run side by side, each in the foreground until stopped; stopping this stops them all.
# They stay in the terminal's own process group, with no input from it: a server that sets the
# terminal up (wrangler dev does) is then never stopped for touching it from the background, and
# Ctrl+C reaches every one. Stopping this stops each server's whole tree (mise, pnpm, astro dev,
# wrangler dev, and what they started), leaves first, and wakes any that was stopped, so a
# stopped one cannot outlive it.
if [ "$verb" = serve ]; then
	pids=()
	# shellcheck disable=SC2329 # run from the traps
	tree() {
		local child
		for child in $(pgrep -P "$1"); do tree "$child"; done
		echo "$1"
	}
	# shellcheck disable=SC2329 # run from the traps
	stop() {
		local pid all=""
		trap - INT TERM EXIT
		for pid in ${pids[@]+"${pids[@]}"}; do all="$all $(tree "$pid")"; done
		# Process ids, one word each.
		# shellcheck disable=SC2086
		if [ -n "${all// /}" ]; then
			kill -TERM $all 2>/dev/null
			kill -CONT $all 2>/dev/null
		fi
	}
	trap 'stop; exit 130' INT
	trap 'stop; exit 143' TERM
	trap stop EXIT
	for task in ${tasks[@]+"${tasks[@]}"}; do
		mise run --quiet "$task" ${args[@]+"${args[@]}"} </dev/null &
		pids+=($!)
	done
	for pid in ${pids[@]+"${pids[@]}"}; do wait "$pid" || status=1; done
	exit "$status"
fi
for task in ${tasks[@]+"${tasks[@]}"}; do
	mise run --quiet "$task" ${args[@]+"${args[@]}"} ${paths[@]+"${paths[@]}"} || status=1
done
exit "$status"
