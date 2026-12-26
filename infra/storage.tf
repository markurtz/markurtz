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

locals {
  # A Lab project's download on the media host: its file's folder, the version, then its name
  # (packages/media-contract, downloadFile), such as /lab/projects/bench/03/3fa9c2e1/plans.pdf.
  # Pictures and films sit one folder higher, and papers' and talks' PDFs open in the browser.
  # A wildcard, not a regular expression: `matches` needs a Business plan, and a `*` here matches
  # anything, slashes too, so the four slashes after /lab/projects are what tell a download.
  project_download = "/lab/projects/*/*/*/*"
}

# A project's downloads save as files. The site links them with the `download` attribute, but
# browsers ignore it for a file on another address, such as media.markurtz.com: without this
# header a PDF opens in the tab and "Download all" leaves the page. Only a file that is there gets
# it: a missing one's error page shows in the tab instead of saving as a file.
resource "cloudflare_ruleset" "media_downloads" {
  zone_id = local.site_zone_id
  kind    = "zone"
  name    = "default"
  phase   = "http_response_headers_transform"
  rules = [{
    action      = "rewrite"
    description = "Project downloads save as files"
    enabled     = true
    expression  = "(http.host eq \"media.markurtz.com\" and http.request.uri.path wildcard \"${local.project_download}\" and http.response.code eq 200)"
    action_parameters = {
      headers = {
        "Content-Disposition" = {
          operation = "set"
          value     = "attachment"
        }
      }
    }
  }]

  lifecycle {
    prevent_destroy = true
  }
}
