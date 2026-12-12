# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# The OpenTofu and provider versions, and where the state lives.
#
# The state is one file in the private R2 bucket markurtz-tofu-state, read through
# the S3 backend. The bucket's address needs the account id, which a backend block
# can't read from a variable, so .mise/tasks/infra/lib/tofu.sh passes it at init time.
terraform {
  required_version = "~> 1.13.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "5.29.0"
    }
  }

  backend "s3" {
    bucket = "markurtz-tofu-state"
    key    = "markurtz.tfstate"
    region = "auto"

    # R2 speaks the S3 API but isn't AWS: skip the AWS-only checks.
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
    use_path_style              = true

    # A lock file beside the state, so two applies never run at once.
    use_lockfile = true
  }
}
