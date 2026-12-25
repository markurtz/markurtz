# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# The site's Workers on their own domains: production on markurtz.com, dev on dev.markurtz.com.
# Their files are wrangler's (apps/web/wrangler.jsonc); a custom domain makes its own DNS record and
# certificate. Each waits for its Worker to be deployed once with wrangler; enable_site_domains
# turns them on per environment. Both are live, so a plan that would take one away is refused:
# taking an environment out of enable_site_domains is done on purpose, with this guard removed in
# the same change.

locals {
  # Each environment, once: its host, the site's Worker and the client Worker that answer on it,
  # and the client Worker's bucket of galleries (clients.tf).
  envs = {
    production = { host = "markurtz.com", site_worker = "markurtz-site", client_worker = "markurtz-clients", bucket = "markurtz-clients" }
    dev        = { host = "dev.markurtz.com", site_worker = "markurtz-site-dev", client_worker = "markurtz-clients-dev", bucket = "markurtz-clients-dev" }
  }
}

resource "cloudflare_workers_custom_domain" "site" {
  for_each = { for env, e in local.envs : env => e if contains(var.enable_site_domains, env) }

  account_id = var.account_id
  zone_id    = local.site_zone_id
  hostname   = each.value.host
  service    = each.value.site_worker

  lifecycle {
    prevent_destroy = true
  }
}
