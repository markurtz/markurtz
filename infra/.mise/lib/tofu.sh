# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# shellcheck shell=bash
# A library: its functions are used by the infra tasks that source it.
# shellcheck disable=SC2034,SC2329
#
# Helpers for the infra tasks, which run in infra/. Sourced, never run; mise does not list it.
# Bash 3.2 compatible.
#
#   tofu_offline_init
#       Installs the provider into infra/.terraform with no backend, so format,
#       lint and setup need no Cloudflare credentials.
#   tofu_backend_init
#       Initializes against the state bucket. Needs CLOUDFLARE_ACCOUNT_ID,
#       TOFU_STATE_ACCESS_KEY_ID and TOFU_STATE_SECRET_ACCESS_KEY, and exports
#       TF_VAR_account_id for the plan.
#   tofu_require <name>...
#       Fails with one line per variable that is unset.
#   tofu_credentials
#       Succeeds when everything a plan needs is set. Prints nothing.

# OpenTofu's folder: the tasks run in it.
INFRA_DIR=.
# The saved plan //infra:plan writes and //infra:apply applies, from infra/: the project's build.
INFRA_PLAN=dist/tfplan

tofu_require() {
	local name missing=0
	for name in "$@"; do
		if [ -z "${!name:-}" ]; then
			echo "infra: $name is not set (DEVELOPING.md, Infrastructure)" >&2
			missing=1
		fi
	done
	return "$missing"
}

tofu_credentials() {
	tofu_require CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID \
		TOFU_STATE_ACCESS_KEY_ID TOFU_STATE_SECRET_ACCESS_KEY 2>/dev/null
}

tofu_offline_init() {
	tofu -chdir="$INFRA_DIR" init -backend=false -input=false -no-color >/dev/null
}

tofu_backend_init() {
	tofu_require CLOUDFLARE_ACCOUNT_ID TOFU_STATE_ACCESS_KEY_ID TOFU_STATE_SECRET_ACCESS_KEY || return 1
	export TF_VAR_account_id="$CLOUDFLARE_ACCOUNT_ID"
	# The S3 backend reads the AWS names; the state bucket's own R2 token fills them.
	AWS_ACCESS_KEY_ID="$TOFU_STATE_ACCESS_KEY_ID" \
		AWS_SECRET_ACCESS_KEY="$TOFU_STATE_SECRET_ACCESS_KEY" \
		tofu -chdir="$INFRA_DIR" init -input=false -reconfigure \
		-backend-config="endpoints={s3=\"https://${CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com\"}"
}

# Runs tofu with the state bucket's credentials, after tofu_backend_init.
tofu_state() {
	AWS_ACCESS_KEY_ID="$TOFU_STATE_ACCESS_KEY_ID" \
		AWS_SECRET_ACCESS_KEY="$TOFU_STATE_SECRET_ACCESS_KEY" \
		tofu -chdir="$INFRA_DIR" "$@"
}
