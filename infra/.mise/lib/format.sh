# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
set -euo pipefail
# shellcheck source=.mise/lib/task.sh
source "$MISE_MONOREPO_ROOT/.mise/lib/task.sh"

select_files '\.(tf|tfvars|tftest\.hcl)$'
if [ -n "${FILES[*]:-}" ]; then
	if [ "${usage_check:-false}" = "true" ]; then
		step opentofu tofu fmt -check -diff "${FILES[@]}"
	else
		step opentofu tofu fmt "${FILES[@]}"
	fi
fi
exit "$STATUS"
