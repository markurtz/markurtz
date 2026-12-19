# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
#
# ts:clean: removes the paths it is given, this project's build and reports; --all also removes
# the project's own node_modules (the repo's clean --all removes every one, the root's included).
set -euo pipefail
if [ "$#" -eq 0 ]; then set -- dist coverage; fi
rm -rf "$@"
if [ "${usage_all:-false}" = "true" ]; then rm -rf node_modules; fi
