# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# R2 buckets.

# The state bucket is the one resource made by hand before OpenTofu could run,
# so it is imported rather than created.
import {
  to = cloudflare_r2_bucket.tofu_state
  id = "${var.account_id}/markurtz-tofu-state/default"
}

resource "cloudflare_r2_bucket" "tofu_state" {
  account_id = var.account_id
  name       = "markurtz-tofu-state"

  lifecycle {
    prevent_destroy = true
  }
}
