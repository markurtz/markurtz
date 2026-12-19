# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# ts:format: formats this project's scripts, styles, Astro and HTML files with the root's oxfmt
# (//:node:format). JSON is the repo's, which formats it everywhere.
set -euo pipefail
# shellcheck source=.mise/lib/task.sh
source "$MISE_MONOREPO_ROOT/.mise/lib/task.sh"

check=()
if [ "${usage_check:-false}" = "true" ]; then check=(--check); fi
select_files '\.([cm]?[jt]sx?|css|astro|html)$'
if [ -n "${FILES[*]:-}" ]; then
	# The formatter runs at the root, so it gets full paths.
	mise run --quiet //:node:format ${check[@]+"${check[@]}"} -- "${FILES[@]/#/$PWD/}"
fi
