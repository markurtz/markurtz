# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# ts:setup: installs the workspace's packages, which every TypeScript project shares
# (//:node:setup). --hooks and --settings are the repo's own.
set -euo pipefail
if [ "${usage_settings:-false}" = "true" ]; then exit 0; fi
if [ "${usage_lock:-false}" = "true" ]; then exec mise run --quiet //:node:setup --lock; fi
exec mise run --quiet //:node:setup
