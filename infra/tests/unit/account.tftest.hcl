# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# The files against a fake Cloudflare provider: nothing here reaches an account. Each run plans
# or applies to the fake one and checks what would be made.

mock_provider "cloudflare" {
  # The rulesets check that a zone's id looks like one.
  mock_resource "cloudflare_zone" {
    defaults = {
      id = "fedcba9876543210fedcba9876543210"
    }
  }
}

variables {
  account_id = "0123456789abcdef0123456789abcdef"
}

run "zones" {
  command = plan

  assert {
    condition     = toset(keys(cloudflare_zone.zones)) == toset(["markurtz.com", "markjkurtz.com", "markkurtzjr.com"])
    error_message = "The account has exactly these three zones."
  }
  assert {
    condition     = alltrue([for r in local.records : contains(keys(local.zone_ids), r.zone)])
    error_message = "Every record names one of the zones."
  }
  assert {
    condition     = alltrue([for r in values(local.records) : can(regex("^[0-9a-f]{32}$", r.id))])
    error_message = "Every record is imported by the 32-character id Cloudflare gave it."
  }
  assert {
    condition     = length(distinct([for r in values(local.records) : r.id])) == length(local.records)
    error_message = "No two records share an id."
  }
  assert {
    condition     = alltrue([for id in values(local.zone_ids) : can(regex("^[0-9a-f]{32}$", id))]) && length(distinct(values(local.zone_ids))) == length(local.zone_ids)
    error_message = "Every zone is imported by its own 32-character id."
  }
  assert {
    condition = (
      alltrue([for z in values(local.redirect_zones) : can(regex("^[0-9a-f]{32}$", z.ruleset))]) &&
      length(distinct([for z in values(local.redirect_zones) : z.ruleset])) == length(local.redirect_zones) &&
      alltrue([for zone in keys(local.redirect_zones) : contains(keys(local.zone_ids), zone) && zone != "markurtz.com"])
    )
    error_message = "Every redirect domain is one of the zones, never markurtz.com, and its rules are imported by their own 32-character id."
  }
}

run "mail_is_refused_on_every_domain" {
  command = plan

  assert {
    condition = alltrue([
      for zone in keys(local.redirect_zones) :
      cloudflare_dns_record.records["${zone} spf"].type == "TXT" &&
      cloudflare_dns_record.records["${zone} spf"].name == zone &&
      cloudflare_dns_record.records["${zone} spf"].content == "\"v=spf1 -all\"" &&
      !cloudflare_dns_record.records["${zone} spf"].proxied &&
      cloudflare_dns_record.records["${zone} dmarc"].type == "TXT" &&
      cloudflare_dns_record.records["${zone} dmarc"].name == "_dmarc.${zone}" &&
      cloudflare_dns_record.records["${zone} dmarc"].content == "\"v=DMARC1; p=reject;\"" &&
      !cloudflare_dns_record.records["${zone} dmarc"].proxied
    ])
    error_message = "A domain that sends no mail says so in its own TXT records, so nobody can send as it."
  }
  assert {
    condition     = alltrue([for r in cloudflare_dns_record.site_mail : r.type == "TXT" && !r.proxied])
    error_message = "markurtz.com's mail records are plain TXT records."
  }
  assert {
    condition = (
      toset(keys(cloudflare_dns_record.no_mail)) == toset(keys(local.zone_ids)) &&
      alltrue([
        for zone, r in cloudflare_dns_record.no_mail :
        r.type == "MX" && r.name == zone && r.content == "." && r.priority == 0 && !r.proxied
      ])
    )
    error_message = "Every zone has a null MX, so mail to it is refused at once."
  }
  assert {
    condition = (
      cloudflare_dns_record.site_mail["spf"].name == "markurtz.com" &&
      cloudflare_dns_record.site_mail["spf"].content == "\"v=spf1 -all\"" &&
      cloudflare_dns_record.site_mail["dmarc"].name == "_dmarc.markurtz.com" &&
      cloudflare_dns_record.site_mail["dmarc"].content == "\"v=DMARC1; p=reject;\""
    )
    error_message = "markurtz.com sends no mail either, and says so the same way."
  }
}

run "every_zone_is_https_only" {
  command = plan

  assert {
    condition = alltrue(flatten([
      for zone in keys(local.zone_ids) : [
        cloudflare_zone_setting.zones["${zone} ssl"].value == "strict",
        cloudflare_zone_setting.zones["${zone} always_use_https"].value == "on",
        cloudflare_zone_setting.zones["${zone} min_tls_version"].value == "1.2",
        cloudflare_zone_setting.zones["${zone} security_header"].value.strict_transport_security.enabled,
        cloudflare_zone_setting.zones["${zone} security_header"].value.strict_transport_security.max_age == 31536000,
        cloudflare_zone_setting.zones["${zone} security_header"].value.strict_transport_security.include_subdomains,
        cloudflare_zone_setting.zones["${zone} security_header"].value.strict_transport_security.nosniff,
      ]
    ]))
    error_message = "Every zone checks certificates fully, sends HTTP on to HTTPS, refuses old TLS, sends HSTS for a year on its subdomains too, and says not to guess a file's type."
  }
  assert {
    condition     = length(cloudflare_zone_setting.zones) == 4 * length(local.zone_ids)
    error_message = "Each zone has exactly its four settings."
  }
}

run "no_bucket_has_a_public_r2_dev_address" {
  command = plan

  assert {
    condition = (
      toset([for d in cloudflare_r2_managed_domain.off : d.bucket_name]) ==
      toset(["markurtz-tofu-state", "markurtz-media", "markurtz-clients", "markurtz-clients-dev"]) &&
      alltrue([for d in cloudflare_r2_managed_domain.off : !d.enabled])
    )
    error_message = "Every bucket, the state and the clients' above all, has its r2.dev address switched off."
  }
}

run "redirects" {
  command = plan

  assert {
    condition = alltrue([
      for r in cloudflare_ruleset.redirect :
      length(r.rules) == 1 &&
      r.rules[0].enabled &&
      r.rules[0].expression == "true" &&
      r.rules[0].action == "redirect" &&
      r.rules[0].action_parameters.from_value.status_code == 301 &&
      r.rules[0].action_parameters.from_value.preserve_query_string &&
      r.rules[0].action_parameters.from_value.target_url.expression == "concat(\"https://markurtz.com\", http.request.uri.path)"
    ])
    error_message = "Both redirect domains send every path, with its query, to the same path on markurtz.com, for good."
  }
  assert {
    condition     = toset(keys(cloudflare_ruleset.redirect)) == toset(["markjkurtz.com", "markkurtzjr.com"])
    error_message = "The two other domains, and only they, redirect everything."
  }
}

# settings.auto.tfvars is copied in with the files, so the switches are set off here by hand.
run "an_environment_switched_off_gets_no_domain_or_route" {
  command = plan

  variables {
    enable_site_domains  = []
    enable_client_routes = []
  }

  assert {
    condition     = length(cloudflare_workers_custom_domain.site) == 0 && length(cloudflare_workers_route.clients) == 0
    error_message = "No domain or route exists until its environment is switched on."
  }
}

run "dev_on" {
  command = plan

  variables {
    enable_site_domains  = ["dev"]
    enable_client_routes = ["dev"]
  }

  assert {
    condition     = [for d in cloudflare_workers_custom_domain.site : d.hostname] == ["dev.markurtz.com"]
    error_message = "Switching dev on gives dev its domain and leaves markurtz.com alone."
  }
  assert {
    condition = (
      cloudflare_workers_custom_domain.site["dev"].service == "markurtz-site-dev" &&
      alltrue([for r in cloudflare_workers_route.clients : r.script == "markurtz-clients-dev"])
    )
    error_message = "dev's domain and routes go to dev's Workers, never production's."
  }
  assert {
    condition     = toset([for r in cloudflare_workers_route.clients : r.pattern]) == toset(["dev.markurtz.com/clients/api/*", "dev.markurtz.com/s/*"])
    error_message = "The client Worker answers its two paths on dev and nothing else."
  }
}

run "production_on" {
  command = plan

  variables {
    enable_site_domains  = ["dev", "production"]
    enable_client_routes = ["dev", "production"]
  }

  assert {
    condition     = toset([for d in cloudflare_workers_custom_domain.site : d.hostname]) == toset(["markurtz.com", "dev.markurtz.com"])
    error_message = "Switching production on gives the site markurtz.com."
  }
  assert {
    condition     = toset([for r in cloudflare_workers_route.clients : r.pattern if startswith(r.pattern, "markurtz.com/")]) == toset(["markurtz.com/clients/api/*", "markurtz.com/s/*"])
    error_message = "The client Worker answers its two paths on markurtz.com."
  }
  assert {
    condition = (
      cloudflare_workers_custom_domain.site["production"].service == "markurtz-site" &&
      alltrue([for r in cloudflare_workers_route.clients : r.script == "markurtz-clients" if startswith(r.pattern, "markurtz.com/")])
    )
    error_message = "markurtz.com's domain and routes go to production's Workers."
  }
}

run "www_and_dev_folder_redirect" {
  command = plan

  assert {
    condition     = cloudflare_dns_record.www.proxied && cloudflare_dns_record.www.content == "markurtz.com"
    error_message = "www.markurtz.com is a proxied placeholder, so its redirect rule answers."
  }
  assert {
    condition = (
      cloudflare_ruleset.site_redirects.rules[0].expression == "(http.host eq \"www.markurtz.com\")" &&
      cloudflare_ruleset.site_redirects.rules[0].action_parameters.from_value.target_url.expression == "concat(\"https://markurtz.com\", http.request.uri.path)"
    )
    error_message = "www sends every path to the same path on markurtz.com."
  }
  assert {
    condition = (
      cloudflare_ruleset.site_redirects.rules[1].expression == "(http.host eq \"markurtz.com\" and (http.request.uri.path eq \"/dev\" or starts_with(http.request.uri.path, \"/dev/\")))" &&
      cloudflare_ruleset.site_redirects.rules[1].action_parameters.from_value.target_url.expression == "wildcard_replace(http.request.uri.path, \"/dev*\", \"https://dev.markurtz.com$${1}\")" &&
      alltrue([for r in cloudflare_ruleset.site_redirects.rules : r.action_parameters.from_value.status_code == 301 && r.action_parameters.from_value.preserve_query_string])
    )
    error_message = "The old /dev/ folder sends each path, with its query, to dev.markurtz.com for good."
  }
}

run "project_downloads_save_as_files" {
  command = plan

  assert {
    condition = (
      cloudflare_ruleset.media_downloads.zone_id == cloudflare_zone.zones["markurtz.com"].id &&
      cloudflare_ruleset.media_downloads.phase == "http_response_headers_transform" &&
      cloudflare_ruleset.media_downloads.rules[0].action_parameters.headers["Content-Disposition"].operation == "set" &&
      cloudflare_ruleset.media_downloads.rules[0].action_parameters.headers["Content-Disposition"].value == "attachment" &&
      cloudflare_ruleset.media_downloads.rules[0].expression == "(http.host eq \"media.markurtz.com\" and http.request.uri.path wildcard \"/lab/projects/*/*/*/*\" and http.response.code eq 200)"
    )
    error_message = "The media host answers a project's download that is there with Content-Disposition: attachment, and a missing one without."
  }
  assert {
    condition = alltrue([for path in [
      "/lab/projects/bench/03/3fa9c2e1/bench-plans.pdf",
      "/lab/projects/coffee-table/112/0123abcd/cut-list.csv",
    ] : can(regex("(?i)^${replace(local.project_download, "*", ".*")}$", path))])
    error_message = "Every project download's address is one the rule names."
  }
  assert {
    condition = !anytrue([for path in [
      "/lab/projects/bench/01/1200-3fa9c2e1.webp",
      "/lab/projects/bench/01/1200-3fa9c2e1-hdr.jpg",
      "/lab/projects/bench/02/video-1080p-3fa9c2e1.mp4",
      "/lab/projects/bench/02/poster-3fa9c2e1.jpg",
      "/professional/research/sparsity/01/3fa9c2e1/paper.pdf",
      "/professional/speaking/genai/01/3fa9c2e1/slides.pdf",
    ] : can(regex("(?i)^${replace(local.project_download, "*", ".*")}$", path))])
    error_message = "Pictures, films, and papers' and talks' PDFs open in the browser as before."
  }
}

run "dev_and_production_share_nothing" {
  command = plan

  assert {
    condition     = length(distinct([for e in local.envs : e.bucket])) == 2 && length(distinct([for e in local.envs : e.client_worker])) == 2
    error_message = "Dev never reads a real client's bucket or links."
  }
  assert {
    condition = (
      cloudflare_workers_kv_namespace.links["production"].title == "markurtz-clients-links" &&
      cloudflare_workers_kv_namespace.links["dev"].title == "markurtz-clients-dev-links" &&
      cloudflare_r2_bucket.clients["production"].name == "markurtz-clients" &&
      cloudflare_r2_bucket.clients["dev"].name == "markurtz-clients-dev"
    )
    error_message = "Each environment has its own bucket of galleries and its own namespace of links."
  }
  assert {
    condition = (
      length(distinct([for e in local.envs : e.host])) == 2 &&
      length(distinct([for e in local.envs : e.site_worker])) == 2 &&
      length(distinct(concat([for e in local.envs : e.site_worker], [for e in local.envs : e.client_worker]))) == 4 &&
      alltrue([for key, route in cloudflare_workers_route.clients : startswith(route.pattern, "${local.envs[split(" ", key)[0]].host}/")])
    )
    error_message = "Each environment has its own host and its own Workers, and its client Worker answers on its site's host."
  }
}

run "refuses_a_wrong_account_id" {
  command = plan

  variables {
    account_id = "not-an-id"
  }

  expect_failures = [var.account_id]
}

run "refuses_an_unknown_environment" {
  command = plan

  variables {
    enable_site_domains  = ["staging"]
    enable_client_routes = ["staging"]
  }

  expect_failures = [var.enable_site_domains, var.enable_client_routes]
}
