# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# ts:test: this project's Vitest tests by type and level (tests/README.md): unit, then
# integration where the project has them. End to end is a project's own, so a project with
# browser tests writes its own test task. --cov counts every unit test, whatever the level, so
# coverage never depends on which tests a level picked.
set -euo pipefail
# shellcheck source=.mise/lib/task.sh
source "$MISE_MONOREPO_ROOT/.mise/lib/task.sh"

test_level
test_types
if [ "$UNIT" = "true" ]; then
	if [ "${usage_cov:-false}" = "true" ]; then
		step "unit (coverage)" vitest_run "" --project unit --coverage
	else
		step "unit ($LEVEL)" vitest_run "$TAGS" --project unit
	fi
fi
if [ "$INT" = "true" ] && [ -d tests/integration ]; then
	step "integration ($LEVEL)" vitest_run "$TAGS" --project integration
fi
exit "$STATUS"
