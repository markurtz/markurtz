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
}

run "mail_is_refused_on_the_redirect_domains" {
  command = plan

  assert {
    condition = alltrue([
      for zone in keys(local.redirect_zones) :
      local.records["${zone} spf"].content == "\"v=spf1 -all\"" &&
      local.records["${zone} dmarc"].content == "\"v=DMARC1; p=reject;\""
    ])
    error_message = "A domain that sends no mail says so, so nobody can send as it."
  }
}

run "redirects" {
  command = plan

  assert {
    condition = alltrue([
      for r in cloudflare_ruleset.redirect :
      r.rules[0].action_parameters.from_value.status_code == 301 &&
      r.rules[0].action_parameters.from_value.target_url.expression == "concat(\"https://markurtz.com\", http.request.uri.path)"
    ])
    error_message = "Both redirect domains send every path to the same path on markurtz.com, for good."
  }
}

run "nothing_is_switched_on_by_default" {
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
    condition     = length(cloudflare_dns_record.pages) == 0
    error_message = "No GitHub Pages record is left to block the custom domain."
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
      cloudflare_ruleset.site_redirects.rules[1].action_parameters.from_value.target_url.expression == "wildcard_replace(http.request.uri.path, \"/dev*\", \"https://dev.markurtz.com$${1}\")" &&
      alltrue([for r in cloudflare_ruleset.site_redirects.rules : r.action_parameters.from_value.status_code == 301 && r.action_parameters.from_value.preserve_query_string])
    )
    error_message = "The old /dev/ folder sends each path, with its query, to dev.markurtz.com for good."
  }
}

run "dev_and_production_share_nothing" {
  command = plan

  assert {
    condition     = length(distinct([for e in local.client_envs : e.bucket])) == 2 && length(distinct([for e in local.client_envs : e.worker])) == 2
    error_message = "Dev never reads a real client's bucket or links."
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
