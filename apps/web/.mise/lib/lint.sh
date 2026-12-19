# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# The site's own lint after the shared one: every color comes from the brand tokens. It reads the
# whole site, so it skips a run whose paths are all elsewhere, and a --changed run when nothing in
# apps/web/ changed.
set -euo pipefail
# shellcheck source=.mise/lib/task.sh
source "$MISE_MONOREPO_ROOT/.mise/lib/task.sh"

if [ "$OUTSIDE" = "true" ] || { [ "$CHANGED" = "true" ] && ! any_changed; }; then exit 0; fi
step colors node .mise/lib/colors.ts
exit "$STATUS"
