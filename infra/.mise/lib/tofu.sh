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
#   tofu_state <args>...
#       Runs tofu with the state bucket's credentials and nothing else of AWS's.
#   tofu_require <name>...
#       Fails with one line per variable that is unset.
#   tofu_credentials
#       Succeeds when everything a plan needs is set. Prints nothing.
#
# Neither init changes .terraform.lock.hcl: a provider whose checksum isn't in it is refused, and
# `mise run setup --lock` is the one command that rewrites it.

# Everything a plan or an apply needs.
TOFU_NEEDS=(CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID TOFU_STATE_ACCESS_KEY_ID TOFU_STATE_SECRET_ACCESS_KEY)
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
	tofu_require "${TOFU_NEEDS[@]}" 2>/dev/null
}

tofu_offline_init() {
	tofu init -backend=false -input=false -no-color -lockfile=readonly >/dev/null
}

# Runs tofu with the state bucket's credentials. The S3 backend reads the AWS names, and the state
# bucket's own R2 token fills them; whatever else of AWS's the shell holds (a session token, a
# profile, another endpoint) would be read too, so it is left out.
tofu_state() {
	env -u AWS_SESSION_TOKEN -u AWS_PROFILE -u AWS_DEFAULT_PROFILE \
		-u AWS_ENDPOINT_URL -u AWS_ENDPOINT_URL_S3 \
		AWS_ACCESS_KEY_ID="$TOFU_STATE_ACCESS_KEY_ID" \
		AWS_SECRET_ACCESS_KEY="$TOFU_STATE_SECRET_ACCESS_KEY" \
		tofu "$@"
}

tofu_backend_init() {
	tofu_require CLOUDFLARE_ACCOUNT_ID TOFU_STATE_ACCESS_KEY_ID TOFU_STATE_SECRET_ACCESS_KEY || return 1
	# The id goes into the state bucket's address, so it is checked before it is used there.
	if ! [[ "$CLOUDFLARE_ACCOUNT_ID" =~ ^[0-9a-f]{32}$ ]]; then
		echo "infra: CLOUDFLARE_ACCOUNT_ID is not the 32-character hex id from the Cloudflare dashboard" >&2
		return 1
	fi
	export TF_VAR_account_id="$CLOUDFLARE_ACCOUNT_ID"
	tofu_state init -input=false -reconfigure -lockfile=readonly \
		-backend-config="endpoints={s3=\"https://${CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com\"}"
}
