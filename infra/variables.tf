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

variable "enable_client_routes" {
  description = "The environments whose client Worker is deployed and should get its routes: dev, production. None by default; settings.auto.tfvars switches them on."
  type        = set(string)
  default     = []

  validation {
    condition     = alltrue([for env in var.enable_client_routes : contains(["dev", "production"], env)])
    error_message = "enable_client_routes may hold only dev and production."
  }
}

variable "enable_site_domains" {
  description = "The environments whose site Worker is deployed and should get its domain: dev, production. None by default; settings.auto.tfvars switches them on."
  type        = set(string)
  default     = []

  validation {
    condition     = alltrue([for env in var.enable_site_domains : contains(["dev", "production"], env)])
    error_message = "enable_site_domains may hold only dev and production."
  }
}
