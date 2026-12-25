# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# OpenTofu and tflint always cover the whole folder: OpenTofu reads it as one module. They skip a
# run whose paths are all elsewhere, and a --changed run when nothing in infra/ changed.
set -euo pipefail
# shellcheck source=.mise/lib/task.sh
source "$MISE_MONOREPO_ROOT/.mise/lib/task.sh"
# shellcheck source=infra/.mise/lib/tofu.sh
source .mise/lib/tofu.sh

if [ "$OUTSIDE" = "true" ] || { [ "$CHANGED" = "true" ] && ! any_changed; }; then exit 0; fi
# Validation needs the provider: without it, its one failure is said once, not twice.
# shellcheck disable=SC2329  # step runs it
validate() {
	tofu_offline_init && tofu validate -no-color
}
step "provider and validate" validate
step "tflint" tflint --config="$MISE_MONOREPO_ROOT/.config/tflint.hcl"
exit "$STATUS"
