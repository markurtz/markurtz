<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Hi, I'm Mark Kurtz

<!-- The blocks between site: markers come from content/ (.config/mise/tasks/repo/lib/readme.ts); edit the content, then run `mise run format`. -->

<!-- >>> site:intro -->
I'm an AI researcher and engineer, and on the side a woodworker and travel photographer.

**[markurtz.github.io/markurtz](https://markurtz.github.io/markurtz/)**
<!-- <<< site:intro -->

## What I work on

I lead open-source work on efficient AI: compressing models, benchmarking deployments and speeding up generation, from research through to tools people run in production. The rest lives on [markurtz.com](https://markurtz.com/): my work, research, talks, writing, furniture builds and photos.

## Open source I lead

<!-- >>> site:software -->
| Project | What it does | Role |
| :-- | :-- | :-- |
| [llm-compressor](https://github.com/vllm-project/llm-compressor) | Quantization and sparsity for LLMs, ready to serve in vLLM. | Creator |
| [guidellm](https://github.com/vllm-project/guidellm) | Benchmark LLM deployments under real-world load. | Creator |
| [speculators](https://github.com/vllm-project/speculators) | Speculative decoding for vLLM: faster generation, same outputs. | Creator |
<!-- <<< site:software -->

## Latest writing

<!-- >>> site:posts -->
- 2025-11-19: [Speculators: Standardized, production-ready speculative decoding](https://developers.redhat.com/articles/2025/11/19/speculators-standardized-production-ready-speculative-decoding) (Red Hat Developer)
- 2025-07-01: [Fly Eagle(3) fly: Faster inference with vLLM & speculative decoding](https://developers.redhat.com/articles/2025/07/01/fly-eagle3-fly-faster-inference-vllm-speculative-decoding) (Red Hat Developer)
- 2025-06-24: [The hidden cost of large language models](https://developers.redhat.com/articles/2025/06/24/hidden-cost-large-language-models) (Red Hat Developer)
- 2025-06-20: [GuideLLM: Evaluate LLM deployments for real-world inference](https://developers.redhat.com/articles/2025/06/20/guidellm-evaluate-llm-deployments-real-world-inference) (Red Hat Developer)
- 2025-06-17: [Axolotl meets LLM Compressor: Fast, sparse, open](https://developers.redhat.com/articles/2025/06/17/axolotl-meets-llm-compressor-fast-sparse-open) (Red Hat Developer)
<!-- <<< site:posts -->

## Talks

<!-- >>> site:talks -->
- [Lossless LLM inference acceleration with Speculators](https://www.youtube.com/watch?v=4TzPQj7sTN8), Red Hat AI Day of Learning · with Megan Flynn, 2025
- [GenAI at Scale: What It Enables, What It Costs, and How To Reduce the Pain](https://www.youtube.com/watch?v=NRHyMDSTU5A), InfoQ Dev Summit Boston, 2025
- [State of LLM Compression from Research to Production](https://www.youtube.com/watch?v=T8XDkZuv7O4), Random Samples AI, 2025
- [Neural Magic keynote at Cerebras AI Day](https://www.youtube.com/watch?v=lpAQRSVkGfY), Cerebras AI Day, 2024
<!-- <<< site:talks -->

## Find me

<!-- >>> site:profiles -->
[markurtz.github.io/markurtz](https://markurtz.github.io/markurtz/) · [GitHub](https://github.com/markurtz) · [LinkedIn](https://www.linkedin.com/in/markkurtzjr) · [Google Scholar](https://scholar.google.com/citations?user=IgQU48oAAAAJ) · [X](https://x.com/markurtz_) · [Instagram](https://www.instagram.com/markjkurtz/) · [Reddit](https://www.reddit.com/user/markurtz/) · [Medium](https://medium.com/@markurtz) · [alphaXiv](https://www.alphaxiv.org/@mark-kurtz)
<!-- <<< site:profiles -->

## About this repository

This repository is the source of [markurtz.com](https://markurtz.com/): an [Astro](https://astro.build) static site built from the YAML in [`content/`](content/) and deployed to GitHub Pages. [DEVELOPING.md](DEVELOPING.md) covers the tools and tasks.

The code is open source under the [Apache License 2.0](LICENSE). My public photos and films are licensed [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), and my writing, art and brand are all rights reserved ([notice](LICENSES/LicenseRef-AllRightsReserved.txt)); my name and logo are not licensed. The site's [colophon](https://markurtz.com/colophon/#licences) says the same.

Found a problem with the site? [Report it here](https://github.com/markurtz/markurtz/issues/new/choose). Security issues go through the [security policy](.github/SECURITY.md).

<!-- TODO: once markurtz.com is live, remove its exclude from .config/lychee.toml so the link checker covers these links. -->
