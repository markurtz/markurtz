# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# What the client Worker needs, once per environment: a private bucket of galleries, a KV
# namespace for the revoked list and share records, and its routes. Dev has its own of each and
# only ever holds sample galleries. The Worker's code and its signing secret are wrangler's
# (api/wrangler.jsonc), so the secret never enters this state.

locals {
  # Both buckets were made by hand (DEVELOPING.md, Photos and films, and Client galleries) and are imported.
  client_envs = {
    production = { bucket = "markurtz-clients", worker = "markurtz-clients", host = "markurtz.com" }
    dev        = { bucket = "markurtz-clients-dev", worker = "markurtz-clients-dev", host = "dev.markurtz.com" }
  }
  # The paths the client Worker answers on each host; the site's Worker has the rest.
  client_paths = ["clients/api/*", "s/*"]
}

import {
  to = cloudflare_r2_bucket.clients["production"]
  id = "${var.account_id}/markurtz-clients/default"
}

import {
  to = cloudflare_r2_bucket.clients["dev"]
  id = "${var.account_id}/markurtz-clients-dev/default"
}

resource "cloudflare_r2_bucket" "clients" {
  for_each = local.client_envs

  account_id = var.account_id
  name       = each.value.bucket

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_workers_kv_namespace" "links" {
  for_each = local.client_envs

  account_id = var.account_id
  title      = "${each.value.worker}-links"

  lifecycle {
    prevent_destroy = true
  }
}

# The KV namespace ids go in api/wrangler.jsonc, which binds them.
output "links_namespace_ids" {
  description = "The client Worker's KV namespace id per environment, for api/wrangler.jsonc."
  value       = { for env, ns in cloudflare_workers_kv_namespace.links : env => ns.id }
}

# Routes take precedence over the site Worker's custom domain on the same host, so these two
# paths reach the client Worker and everything else the site. Each waits for its Worker to be
# deployed once with wrangler; enable_client_routes turns them on per environment.
resource "cloudflare_workers_route" "clients" {
  for_each = {
    for pair in setproduct(keys(local.client_envs), local.client_paths) :
    "${pair[0]} ${pair[1]}" => { env = pair[0], path = pair[1] }
    if contains(var.enable_client_routes, pair[0])
  }

  zone_id = local.site_zone_id
  pattern = "${local.client_envs[each.value.env].host}/${each.value.path}"
  script  = local.client_envs[each.value.env].worker
}
