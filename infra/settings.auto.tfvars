# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# What is switched on. A Worker's domain or routes can only be made once wrangler has deployed
# it, so each environment is added here after its first deploy (DEVELOPING.md, Infrastructure).
# Adding production to enable_site_domains is the cut-over from GitHub Pages.
enable_site_domains  = ["dev"]
enable_client_routes = ["dev"]
