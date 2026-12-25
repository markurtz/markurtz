# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# What existed before OpenTofu, each by the id Cloudflare gave it, and the client Worker's KV
# namespaces, whose ids wrangler.jsonc names (apps/api/tests/unit/source/config.test.ts checks
# the two agree). With these, a lost state can be rebuilt from the account up to what OpenTofu
# made itself: www.markurtz.com and markurtz.com's redirect rules, its mail records, every zone's
# null MX, the rule that saves project downloads as files, the Worker domains and routes, and
# each bucket's r2.dev switch. Those are still in the account, and Cloudflare refuses a second
# record, route or rule set where one is: each needs an import block of its own, by the id the
# dashboard shows, before an apply on a new state can pass. They have a file of their own because
# `tofu test` can't run imports: infra:test leaves this file out.

import {
  to = cloudflare_r2_bucket.tofu_state
  id = "${var.account_id}/markurtz-tofu-state/default"
}

import {
  to = cloudflare_r2_bucket.media
  id = "${var.account_id}/markurtz-media/default"
}

import {
  to = cloudflare_r2_bucket.clients["production"]
  id = "${var.account_id}/markurtz-clients/default"
}

import {
  to = cloudflare_r2_bucket.clients["dev"]
  id = "${var.account_id}/markurtz-clients-dev/default"
}

import {
  for_each = local.zone_ids
  to       = cloudflare_zone.zones[each.key]
  id       = each.value
}

import {
  for_each = local.records
  to       = cloudflare_dns_record.records[each.key]
  id       = "${local.zone_ids[each.value.zone]}/${each.value.id}"
}

import {
  for_each = local.redirect_zones
  to       = cloudflare_ruleset.redirect[each.key]
  id       = "zones/${local.zone_ids[each.key]}/${each.value.ruleset}"
}

import {
  for_each = { production = "4c5c4f385ab24e32b04eedd247792241", dev = "3bfce801d5dc4f969911f69050ccc4d1" }
  to       = cloudflare_workers_kv_namespace.links[each.key]
  id       = "${var.account_id}/${each.value}"
}

import {
  for_each = local.zone_settings
  to       = cloudflare_zone_setting.zones[each.key]
  id       = "${local.zone_ids[each.value.zone]}/${each.value.setting}"
}
