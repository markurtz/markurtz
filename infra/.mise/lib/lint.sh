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
step "provider" tofu_offline_init
step "validate" tofu -chdir="$INFRA_DIR" validate -no-color
step "tflint" tflint --chdir="$INFRA_DIR" --config="$MISE_MONOREPO_ROOT/.config/tflint.hcl"
exit "$STATUS"
