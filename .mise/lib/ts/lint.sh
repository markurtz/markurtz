# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# ts:lint: lints this project's scripts with the root's oxlint (//:node:lint), then type-checks
# it: an Astro project with astro check, which reads its .astro files too; any other with tsc and
# its own tsconfig.json, and tests/tsconfig.json where its tests have their own.
set -euo pipefail
# shellcheck source=.mise/lib/task.sh
source "$MISE_MONOREPO_ROOT/.mise/lib/task.sh"

select_files '\.([cm]?[jt]sx?|astro)$'
if [ -n "${FILES[*]:-}" ]; then
	# The linter runs at the root, so it gets full paths.
	mise run --quiet //:node:lint -- "${FILES[@]/#/$PWD/}" || STATUS=1
elif [ "$OUTSIDE" = "true" ] || { [ "$CHANGED" = "true" ] && ! any_changed; }; then
	# The paths are all elsewhere, or nothing here changed: no types to check. A deleted script or
	# a changed tsconfig.json, package.json or content file still checks them.
	exit 0
fi
if [ -f astro.config.mjs ]; then
	step types pnpm exec astro check --minimumSeverity warning
else
	for config in tsconfig.json tests/tsconfig.json; do
		if [ -f "$config" ]; then step "types ($config)" pnpm exec tsc --noEmit -p "$config"; fi
	done
fi
exit "$STATUS"
