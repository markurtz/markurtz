# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# The site's Workers on their own domains: production on markurtz.com, dev on dev.markurtz.com.
# Their files are wrangler's (apps/web/wrangler.jsonc); a custom domain makes its own DNS record and
# certificate. Each waits for its Worker to be deployed once with wrangler; enable_site_domains
# turns them on per environment. Both are live, so a plan that would take one away is refused:
# taking an environment out of enable_site_domains is done on purpose, with this guard removed in
# the same change.

locals {
  site_envs = {
    production = { worker = "markurtz-site", host = "markurtz.com" }
    dev        = { worker = "markurtz-site-dev", host = "dev.markurtz.com" }
  }
}

resource "cloudflare_workers_custom_domain" "site" {
  for_each = { for env, s in local.site_envs : env => s if contains(var.enable_site_domains, env) }

  account_id = var.account_id
  zone_id    = local.site_zone_id
  hostname   = each.value.host
  service    = each.value.worker

  lifecycle {
    prevent_destroy = true
  }
}
