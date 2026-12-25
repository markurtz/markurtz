# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# The site's own lint after the shared one: every color comes from the brand tokens. It reads the
# whole site and the shared packages, so it skips a run whose paths are all outside both, and a
# --changed run when nothing in apps/web/ or packages/ changed.
set -euo pipefail

# The paths as typed: the shared helper keeps only the ones inside this project.
SHARED=false
typed=()
eval "typed=(${usage_paths:-})"
for path in ${typed[@]+"${typed[@]}"}; do
	full=$(cd "$path" 2>/dev/null && pwd) || full="$(cd "$(dirname "$path")" 2>/dev/null && pwd)/$(basename "$path")"
	case "$full/" in "$MISE_MONOREPO_ROOT"/packages/*) SHARED=true ;; esac
done
unset typed path full

# shellcheck source=.mise/lib/task.sh
source "$MISE_MONOREPO_ROOT/.mise/lib/task.sh"

packages_changed() {
	[ -n "$(git -c core.quotepath=off status --porcelain --untracked-files=all -- "$MISE_MONOREPO_ROOT/packages")" ]
}

if [ "$OUTSIDE" = "true" ] && [ "$SHARED" = "false" ]; then exit 0; fi
if [ "$CHANGED" = "true" ]; then
	if [ "$OUTSIDE" = "true" ]; then
		packages_changed || exit 0
	elif ! any_changed && ! packages_changed; then
		exit 0
	fi
fi
step colors node .mise/lib/colors.ts
exit "$STATUS"
