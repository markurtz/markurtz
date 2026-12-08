<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

<!-- >>> hello-agentic:header -->
<h1 align="center">markurtz</h1>

<p align="center">
  <em>Mark Kurtz's personal site and GitHub profile</em>
</p>
<!-- <<< hello-agentic:header -->

<!-- >>> hello-agentic:badges -->
<p align="center">
  <a href="https://github.com/markurtz/markurtz/releases">
    <img src="https://img.shields.io/github/v/release/markurtz/markurtz?label=Release" alt="GitHub Release">
  </a>
  <br/>
  <a href="https://github.com/markurtz/markurtz/actions/workflows/main.yml">
    <img src="https://github.com/markurtz/markurtz/actions/workflows/main.yml/badge.svg?branch=main" alt="CI">
  </a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/markurtz/markurtz">
    <img src="https://api.scorecard.dev/projects/github.com/markurtz/markurtz/badge" alt="OpenSSF Scorecard">
  </a>
  <a href="https://github.com/markurtz/markurtz/actions/workflows/agents-verify.yml">
    <img src="https://github.com/markurtz/markurtz/actions/workflows/agents-verify.yml/badge.svg?branch=main" alt="Agent-ready">
  </a>
  <br/>
  <a href="https://github.com/markurtz/markurtz/blob/main/LICENSE">
    <img src="https://img.shields.io/badge/License-Apache%202.0-blue" alt="License: Apache 2.0">
  </a>
</p>
<!-- <<< hello-agentic:badges -->

<!-- >>> hello-agentic:links -->
<p align="center">
  <a href="https://github.com/markurtz/markurtz#readme">Documentation</a> |
  <a href="https://github.com/markurtz/markurtz/tree/main/examples">Examples</a> |
  <a href="https://github.com/markurtz/markurtz/blob/main/CHANGELOG.md">Changelog</a> |
  <a href="https://github.com/markurtz/markurtz/milestones">Roadmap</a> |
  <a href="https://github.com/markurtz/markurtz/issues">Issues</a>
</p>
<!-- <<< hello-agentic:links -->

<!-- >>> hello-agentic:status -->
> [!NOTE]
> Pre-1.0: the API may change between minor releases.
<!-- <<< hello-agentic:status -->

## Overview

<!-- Describe what this project does and who it is for in two or three sentences. -->

`markurtz`: Mark Kurtz's personal site and GitHub profile.

<!-- >>> hello-agentic:demo -->
## Example

Start the local development server or build the static site:

```bash
mise run web:serve   # dev server with live reload
mise run web:build   # static site in out/
```
<!-- <<< hello-agentic:demo -->

## Why Use markurtz?

<!-- List three to six benefits a reader can check for themselves. -->

- **Agent-ready from day one:** [AGENTS.md](https://github.com/markurtz/markurtz/blob/main/AGENTS.md) is generated from the repository's own tasks and checked in CI, so people and AI coding agents get the same, accurate instructions.
- **One command per job:** every tool is pinned and run through [mise](https://mise.jdx.dev) verbs (`mise run setup`, `check`, `security`), identically on laptops, in the dev container and in CI.
- **Secure by default:** secret, dependency, configuration and workflow scans on every change, SHA-pinned actions, and least-privilege workflows.
- **License clean:** every file carries an SPDX header or a [REUSE.toml](https://github.com/markurtz/markurtz/blob/main/REUSE.toml) entry, checked on every change.

## Comparisons

<!-- Compare this project with the alternatives your users consider, in three columns or fewer. -->

| Feature | Typical setup | markurtz |
| :-- | :-- | :-- |
| **Tool versions** | Whatever is installed locally | Pinned per repository, installed by `mise run setup` |
| **Local and CI** | Separate scripts that drift apart | The same mise verbs in both |
| **Agent guidance** | Hand-written, often stale | Generated from the tasks and drift-checked in CI |

<!-- Say who should pick something else, and what. -->

**When not to use it:** for a one-off script that will never be released or shared.

<!-- >>> hello-agentic:install -->
<!-- <<< hello-agentic:install -->

<!-- >>> hello-agentic:packages -->
<!-- <<< hello-agentic:packages -->

<!-- >>> hello-agentic:docs -->
## Documentation

- [Developing](https://github.com/markurtz/markurtz/blob/main/DEVELOPING.md): the tools and every `mise run` task.
- [Examples](https://github.com/markurtz/markurtz/tree/main/examples): runnable examples, tested in CI.
- [Changelog](https://github.com/markurtz/markurtz/blob/main/CHANGELOG.md): what changed in each release.
<!-- <<< hello-agentic:docs -->

<!-- >>> hello-agentic:contributing -->
## Contributing

Contributions are welcome: [CONTRIBUTING.md](https://github.com/markurtz/markurtz/blob/main/.github/CONTRIBUTING.md) covers the workflow and [DEVELOPING.md](https://github.com/markurtz/markurtz/blob/main/DEVELOPING.md) the tools. Set up a checkout with [mise](https://mise.jdx.dev), which installs every pinned tool:

```bash
git clone https://github.com/markurtz/markurtz.git
cd markurtz
mise trust && mise run setup
```

Sign off every commit (`git commit -s`) under the [Developer Certificate of Origin](https://developercertificate.org). AI coding agents read [AGENTS.md](https://github.com/markurtz/markurtz/blob/main/AGENTS.md); AI-assisted contributions follow [AI_POLICY.md](https://github.com/markurtz/markurtz/blob/main/.github/AI_POLICY.md). Everyone follows the [Code of Conduct](https://github.com/markurtz/markurtz/blob/main/.github/CODE_OF_CONDUCT.md).
<!-- <<< hello-agentic:contributing -->

<!-- >>> hello-agentic:support -->
## Support & Security

- Questions and help: [SUPPORT.md](https://github.com/markurtz/markurtz/blob/main/.github/SUPPORT.md).
- Report a vulnerability privately through [GitHub](https://github.com/markurtz/markurtz/security/advisories/new), never in a public issue; [SECURITY.md](https://github.com/markurtz/markurtz/blob/main/.github/SECURITY.md) has the policy.
<!-- <<< hello-agentic:support -->

<!-- >>> hello-agentic:license -->
## License

Licensed under the Apache License 2.0. See the [LICENSE](https://github.com/markurtz/markurtz/blob/main/LICENSE) and [NOTICE](https://github.com/markurtz/markurtz/blob/main/NOTICE) files for details. Every file carries SPDX license and copyright tags, or an entry in [REUSE.toml](https://github.com/markurtz/markurtz/blob/main/REUSE.toml), following the [REUSE specification](https://reuse.software). Each release attaches `THIRD_PARTY_LICENSES.txt`, the licenses of the runtime dependencies.
<!-- <<< hello-agentic:license -->

<!-- >>> hello-agentic:citation -->
## Citation

If you use markurtz in your research, please cite it (GitHub's "Cite this repository" button reads the same [CITATION.cff](https://github.com/markurtz/markurtz/blob/main/CITATION.cff)):

```bibtex
@software{markurtz,
  author = {Kurtz, Mark},
  title = {markurtz},
  year = {2026},
  url = {https://github.com/markurtz/markurtz}
}
```
<!-- <<< hello-agentic:citation -->
