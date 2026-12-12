# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# The three zones, their DNS records and the two redirect domains' rules. All of them existed
# before OpenTofu, so each is imported by the id Cloudflare gave it; the import blocks stay so
# a fresh state can be rebuilt from the account.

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

  # GitHub Pages' records for markurtz.com. They leave the state at the cut-over, in the same
  # change that adds production to enable_site_domains, so they are not protected.
  pages_records = {
    "A 108"     = { id = "15eadd3f349a3ce740aa698845c01eca", type = "A", name = "markurtz.com", content = "185.199.108.153" }
    "A 109"     = { id = "79f6028f025914a51f21e15889da75c1", type = "A", name = "markurtz.com", content = "185.199.109.153" }
    "A 110"     = { id = "df430215c2dd6d19141e714eea835861", type = "A", name = "markurtz.com", content = "185.199.110.153" }
    "A 111"     = { id = "2dffb809723228085c6ffa85864a5ad1", type = "A", name = "markurtz.com", content = "185.199.111.153" }
    "AAAA 8000" = { id = "6b692ced864a1a868745c68b177af047", type = "AAAA", name = "markurtz.com", content = "2606:50c0:8000::153" }
    "AAAA 8001" = { id = "42e15d47a2d471dd482077cb70be7212", type = "AAAA", name = "markurtz.com", content = "2606:50c0:8001::153" }
    "AAAA 8002" = { id = "e3fe38c7b7b7c18d3e350264ca77a5cd", type = "AAAA", name = "markurtz.com", content = "2606:50c0:8002::153" }
    "AAAA 8003" = { id = "a1ff83de7935d94d372f9f298b33867b", type = "AAAA", name = "markurtz.com", content = "2606:50c0:8003::153" }
    "www"       = { id = "2e59966d456da9fc6ec50d07dbcdf502", type = "CNAME", name = "www.markurtz.com", content = "markurtz.github.io" }
    "challenge" = { id = "670511b391d761a23b327c776de99ace", type = "TXT", name = "_github-pages-challenge-markurtz.markurtz.com", content = "\"31bc6584fd9dd69d87e24473e8f784\"" }
  }
}

import {
  for_each = local.zone_ids
  to       = cloudflare_zone.zones[each.key]
  id       = each.value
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

import {
  for_each = local.records
  to       = cloudflare_dns_record.records[each.key]
  id       = "${local.zone_ids[each.value.zone]}/${each.value.id}"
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

import {
  for_each = local.pages_records
  to       = cloudflare_dns_record.pages[each.key]
  id       = "${local.zone_ids["markurtz.com"]}/${each.value.id}"
}

resource "cloudflare_dns_record" "pages" {
  for_each = local.pages_records

  zone_id = local.site_zone_id
  type    = each.value.type
  name    = each.value.name
  content = each.value.content
  proxied = false
  ttl     = 1
}

import {
  for_each = local.redirect_zones
  to       = cloudflare_ruleset.redirect[each.key]
  id       = "zones/${local.zone_ids[each.key]}/${each.value.ruleset}"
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
}
