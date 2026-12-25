# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# The three zones, their DNS records and the redirect rules. The zones, the records in
# local.records and the redirect domains' rules existed before OpenTofu, so each is imported by
# the id Cloudflare gave it (imports.tf); www.markurtz.com, its rules, markurtz.com's mail
# records and every zone's "no mail here" record were made by OpenTofu.

locals {
  zone_ids = {
    "markurtz.com"    = "dcebfe7efccfbf3b0cf5d9de555bcad2"
    "markjkurtz.com"  = "37649c2b0b8870d502fcaeb8a0488311"
    "markkurtzjr.com" = "590c5667074f8c60632779ecb7b7e6c4"
  }
  # The domains that only send visitors on to markurtz.com.
  redirect_zones = {
    "markjkurtz.com"  = { ruleset = "5a653778e1144b97ad4bcffbd55acf29", description = "Redirect to markurtz.com" }
    "markkurtzjr.com" = { ruleset = "bddac480f3c14f8f8f9f6a297baf5df6", description = "Forward to markurtz.com" }
  }
  site_zone_id = cloudflare_zone.zones["markurtz.com"].id

  # The records that stay. The redirect domains' apex and www are proxied placeholders, so
  # their redirect rule answers; nothing on those domains sends mail.
  records = {
    "markjkurtz.com A"       = { zone = "markjkurtz.com", id = "b6a892018f0c4024b1b996c0b4183a3c", type = "A", name = "markjkurtz.com", content = "192.0.2.1", proxied = true }
    "markjkurtz.com www"     = { zone = "markjkurtz.com", id = "15df06ed3eb30ab9ce72f1d0f1dcbc0e", type = "CNAME", name = "www.markjkurtz.com", content = "markjkurtz.com", proxied = true }
    "markjkurtz.com google"  = { zone = "markjkurtz.com", id = "25d4e0d267bb6dff74122baa48cee9a0", type = "CNAME", name = "c7dwzjuqohh3.markjkurtz.com", content = "gv-njzbou2on4k3rn.dv.googlehosted.com", proxied = false }
    "markjkurtz.com dmarc"   = { zone = "markjkurtz.com", id = "776ec239d637fc5cc94eea34ba6e4753", type = "TXT", name = "_dmarc.markjkurtz.com", content = "\"v=DMARC1; p=reject;\"", proxied = false }
    "markjkurtz.com spf"     = { zone = "markjkurtz.com", id = "e210f67797afdc942337e4f721902435", type = "TXT", name = "markjkurtz.com", content = "\"v=spf1 -all\"", proxied = false }
    "markkurtzjr.com A"      = { zone = "markkurtzjr.com", id = "99d3c5f766287c66764a3e9c39ed8122", type = "A", name = "markkurtzjr.com", content = "192.0.2.1", proxied = true }
    "markkurtzjr.com www"    = { zone = "markkurtzjr.com", id = "16d3e38c601ffe38fb415c28ad9ac324", type = "CNAME", name = "www.markkurtzjr.com", content = "markkurtzjr.com", proxied = true }
    "markkurtzjr.com google" = { zone = "markkurtzjr.com", id = "d847ad4306ac6ef90bf08b80ab254ada", type = "CNAME", name = "65gkwmgazeze.markkurtzjr.com", content = "gv-2aas767fhqwook.dv.googlehosted.com", proxied = false }
    "markkurtzjr.com dmarc"  = { zone = "markkurtzjr.com", id = "a1a71fb7b1ea9368a28e8adaae0855af", type = "TXT", name = "_dmarc.markkurtzjr.com", content = "\"v=DMARC1; p=reject;\"", proxied = false }
    "markkurtzjr.com spf"    = { zone = "markkurtzjr.com", id = "e271fa2ef2fb0b508454641c45d7b708", type = "TXT", name = "markkurtzjr.com", content = "\"v=spf1 -all\"", proxied = false }
    "markurtz.com google"    = { zone = "markurtz.com", id = "f0825c1d57d87aca511a9ef005a042f9", type = "CNAME", name = "uatwkpslavcr.markurtz.com", content = "gv-23gbonnewihb36.dv.googlehosted.com", proxied = false }
  }
}

resource "cloudflare_zone" "zones" {
  for_each = local.zone_ids

  account = { id = var.account_id }
  name    = each.key
  type    = "full"

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_dns_record" "records" {
  for_each = local.records

  zone_id = cloudflare_zone.zones[each.value.zone].id
  type    = each.value.type
  name    = each.value.name
  content = each.value.content
  proxied = each.value.proxied
  ttl     = 1

  lifecycle {
    prevent_destroy = true
  }
}

# www.markurtz.com: a proxied placeholder, so the redirect rule below answers it.
resource "cloudflare_dns_record" "www" {
  zone_id = local.site_zone_id
  type    = "CNAME"
  name    = "www.markurtz.com"
  content = "markurtz.com"
  proxied = true
  ttl     = 1

  lifecycle {
    prevent_destroy = true
  }
}

# markurtz.com sends no mail either: no server may send as it, and mail that claims to be from it
# is refused, so nobody can send a fake gallery link in its name.
resource "cloudflare_dns_record" "site_mail" {
  for_each = {
    spf   = { name = "markurtz.com", content = "\"v=spf1 -all\"" }
    dmarc = { name = "_dmarc.markurtz.com", content = "\"v=DMARC1; p=reject;\"" }
  }

  zone_id = local.site_zone_id
  type    = "TXT"
  name    = each.value.name
  content = each.value.content
  proxied = false
  ttl     = 1

  lifecycle {
    prevent_destroy = true
  }
}

# No zone takes mail: a null MX (RFC 7505) tells a sender so at once, instead of leaving it to
# try the address the domain's A record names.
resource "cloudflare_dns_record" "no_mail" {
  for_each = local.zone_ids

  zone_id  = cloudflare_zone.zones[each.key].id
  type     = "MX"
  name     = each.key
  content  = "."
  priority = 0
  proxied  = false
  ttl      = 1

  lifecycle {
    prevent_destroy = true
  }
}

# markurtz.com's own redirects: www to the bare domain, and the old /dev/ folder, where GitHub
# Pages served main, to the same path on dev.markurtz.com. Both keep the query string.
resource "cloudflare_ruleset" "site_redirects" {
  zone_id = local.site_zone_id
  kind    = "zone"
  name    = "default"
  phase   = "http_request_dynamic_redirect"
  rules = [
    {
      action      = "redirect"
      description = "www to markurtz.com"
      enabled     = true
      expression  = "(http.host eq \"www.markurtz.com\")"
      action_parameters = {
        from_value = {
          preserve_query_string = true
          status_code           = 301
          target_url = {
            expression = "concat(\"https://markurtz.com\", http.request.uri.path)"
          }
        }
      }
    },
    {
      action      = "redirect"
      description = "/dev/ to dev.markurtz.com"
      enabled     = true
      expression  = "(http.host eq \"markurtz.com\" and (http.request.uri.path eq \"/dev\" or starts_with(http.request.uri.path, \"/dev/\")))"
      action_parameters = {
        from_value = {
          preserve_query_string = true
          status_code           = 301
          target_url = {
            expression = "wildcard_replace(http.request.uri.path, \"/dev*\", \"https://dev.markurtz.com$${1}\")"
          }
        }
      }
    },
  ]

  lifecycle {
    prevent_destroy = true
  }
}

# Every path on a redirect domain goes to the same path on markurtz.com.
resource "cloudflare_ruleset" "redirect" {
  for_each = local.redirect_zones

  zone_id = cloudflare_zone.zones[each.key].id
  kind    = "zone"
  name    = "default"
  phase   = "http_request_dynamic_redirect"
  rules = [{
    action      = "redirect"
    description = each.value.description
    enabled     = true
    expression  = "true"
    action_parameters = {
      from_value = {
        preserve_query_string = true
        status_code           = 301
        target_url = {
          expression = "concat(\"https://markurtz.com\", http.request.uri.path)"
        }
      }
    }
  }]

  lifecycle {
    prevent_destroy = true
  }
}
