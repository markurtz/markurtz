# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# R2 buckets.

# The state bucket, made by hand before OpenTofu could run and imported (imports.tf).
resource "cloudflare_r2_bucket" "tofu_state" {
  account_id = var.account_id
  name       = "markurtz-tofu-state"

  lifecycle {
    prevent_destroy = true
  }
}

# The public bucket of photos and films, made by hand in 0.1.0 (DEVELOPING.md, Photos and
# films). Its custom domain, media.markurtz.com, and that domain's DNS record stay R2's: the
# provider can't import an R2 custom domain, so it is left as the dashboard made it.
resource "cloudflare_r2_bucket" "media" {
  account_id = var.account_id
  name       = "markurtz-media"

  lifecycle {
    prevent_destroy = true
  }
}
