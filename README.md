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

## Hi, I'm Mark

<!-- The blocks between site: markers come from content/ (scripts/readme/generate.ts); edit the content, then run `mise run gen`. -->

<!-- >>> site:intro -->
Mark Kurtz makes large language models smaller, faster and cheaper to run. He builds furniture from raw lumber and photographs far-off places.

The site: [markurtz.github.io/markurtz](https://markurtz.github.io/markurtz/).
<!-- <<< site:intro -->

### Open source I lead

<!-- >>> site:software -->
| Project | What it does | Role |
| :-- | :-- | :-- |
| [llm-compressor](https://github.com/vllm-project/llm-compressor) | Smaller models, same answers. | Creator |
| [guidellm](https://github.com/vllm-project/guidellm) | Know your load before you buy the hardware. | Creator |
| [speculators](https://github.com/vllm-project/speculators) | Faster generation, same outputs. | Creator |
<!-- <<< site:software -->

### Latest writing

<!-- >>> site:posts -->
- 2025-11-19: [Speculators: Standardized, production-ready speculative decoding](https://developers.redhat.com/articles/2025/11/19/speculators-standardized-production-ready-speculative-decoding) (Red Hat Developer)
- 2025-07-01: [Fly Eagle(3) fly: Faster inference with vLLM & speculative decoding](https://developers.redhat.com/articles/2025/07/01/fly-eagle3-fly-faster-inference-vllm-speculative-decoding) (Red Hat Developer)
- 2025-06-24: [The hidden cost of large language models](https://developers.redhat.com/articles/2025/06/24/hidden-cost-large-language-models) (Red Hat Developer)
- 2025-06-20: [GuideLLM: Evaluate LLM deployments for real-world inference](https://developers.redhat.com/articles/2025/06/20/guidellm-evaluate-llm-deployments-real-world-inference) (Red Hat Developer)
- 2025-06-17: [Axolotl meets LLM Compressor: Fast, sparse, open](https://developers.redhat.com/articles/2025/06/17/axolotl-meets-llm-compressor-fast-sparse-open) (Red Hat Developer)
<!-- <<< site:posts -->

### Talks

<!-- >>> site:talks -->
- [GenAI at Scale: What It Enables, What It Costs, and How To Reduce the Pain](https://www.youtube.com/watch?v=NRHyMDSTU5A), InfoQ Dev Summit Boston, 2025
- [Neural Magic keynote at Cerebras AI Day](https://www.youtube.com/watch?v=lpAQRSVkGfY), Cerebras AI Day, 2024
- [Lossless LLM inference acceleration with Speculators](https://www.youtube.com/watch?v=4TzPQj7sTN8), Red Hat, 2025
- [State of LLM Compression from Research to Production](https://www.youtube.com/watch?v=T8XDkZuv7O4), Random Samples AI, 2025
<!-- <<< site:talks -->

### This repository

This repository is the site itself: an [Astro](https://astro.build) static site built from the YAML in [`content/`](content/), deployed to GitHub Pages, with a small API for the contact form in [`apps/api/`](apps/api/). [DEVELOPING.md](DEVELOPING.md) covers the tools and tasks, and [`docs/site/`](docs/site/) the design.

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
