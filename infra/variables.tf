# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

variable "account_id" {
  description = "The Cloudflare account id: the CLOUDFLARE_ACCOUNT_ID environment variable, passed as TF_VAR_account_id."
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.account_id))
    error_message = "account_id must be the 32-character hex id from the Cloudflare dashboard."
  }
}
