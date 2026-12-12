# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project

# tflint: the rules built in for every Terraform and OpenTofu file. No plugin to download.
plugin "terraform" {
  enabled = true
  preset  = "all"
}

# One root module: the file names say what each holds (infra/README.md).
rule "terraform_standard_module_structure" {
  enabled = false
}
