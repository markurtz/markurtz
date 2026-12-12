# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# What existed before OpenTofu, each by the id Cloudflare gave it. The blocks stay, so a fresh
# state can be rebuilt from the account. They have a file of their own because `tofu test` can't
# run imports: infra:test leaves this file out.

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
  for_each = local.pages_records
  to       = cloudflare_dns_record.pages[each.key]
  id       = "${local.zone_ids["markurtz.com"]}/${each.value.id}"
}

import {
  for_each = local.redirect_zones
  to       = cloudflare_ruleset.redirect[each.key]
  id       = "zones/${local.zone_ids[each.key]}/${each.value.ruleset}"
}
