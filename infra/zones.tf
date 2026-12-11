# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# The markurtz.com zone, read by name until its import defines it here.
data "cloudflare_zone" "site" {
  filter = {
    name = "markurtz.com"
  }
}
