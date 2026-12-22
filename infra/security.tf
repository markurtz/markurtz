# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# Settings that keep every visit on HTTPS and every private bucket private. OpenTofu owns them:
# the zone settings are imported (imports.tf) and set here, the r2.dev switches are made here,
# and the weekly drift check reports any of them changed by hand.

locals {
  # Each zone's TLS settings: full checks of the origin's certificate, HTTP sent on to HTTPS, no
  # TLS older than 1.2, and HSTS for a year on the zone and its subdomains (the site's _headers
  # send the same).
  zone_settings = merge([
    for zone in keys(local.zone_ids) : {
      "${zone} ssl"              = { zone = zone, setting = "ssl", value = "strict" }
      "${zone} always_use_https" = { zone = zone, setting = "always_use_https", value = "on" }
      "${zone} min_tls_version"  = { zone = zone, setting = "min_tls_version", value = "1.2" }
      "${zone} security_header" = {
        zone    = zone
        setting = "security_header"
        value = {
          strict_transport_security = {
            enabled            = true
            max_age            = 31536000
            include_subdomains = true
            preload            = false
            nosniff            = true
          }
        }
      }
    }
  ]...)

  # Every bucket, by its resource: none has a public r2.dev address. The site's photos are public
  # only through media.markurtz.com, and the client and state buckets never are.
  private_buckets = merge(
    { tofu_state = cloudflare_r2_bucket.tofu_state.name, media = cloudflare_r2_bucket.media.name },
    { for env, b in cloudflare_r2_bucket.clients : "clients ${env}" => b.name },
  )
}

resource "cloudflare_zone_setting" "zones" {
  for_each = local.zone_settings

  zone_id    = cloudflare_zone.zones[each.value.zone].id
  setting_id = each.value.setting
  value      = each.value.value
}

# The provider can't import a bucket's r2.dev switch; making it sets the switch, whatever it was.
resource "cloudflare_r2_managed_domain" "off" {
  for_each = local.private_buckets

  account_id  = var.account_id
  bucket_name = each.value
  enabled     = false
}
