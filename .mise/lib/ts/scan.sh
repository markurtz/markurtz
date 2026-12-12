# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# ts:scan: checks the licenses of this project's runtime packages. The check runs at the root
# (//:node:scan), so it is told which package to read; without that it would read the nearly
# empty root and pass. It writes no SARIF, and --settings is the repo's.
set -euo pipefail
# shellcheck source=.mise/lib/task.sh
source "$MISE_MONOREPO_ROOT/.mise/lib/task.sh"
if [ "${usage_settings:-false}" = "true" ]; then exit 0; fi
name=$(node -p 'require("./package.json").name')
exec mise run --quiet //:node:scan --filter "$name"
