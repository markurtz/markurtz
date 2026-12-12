# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# The Cloudflare provider reads its API token from CLOUDFLARE_API_TOKEN. Plans use
# a read-only token and applies a write token; neither is ever in a file.
provider "cloudflare" {}
