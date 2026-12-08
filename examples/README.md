<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Examples

Runnable examples of markurtz, one folder per task. Every example checks its own results and exits non-zero when they are wrong, so running it is the test: the end-to-end tier runs them all with `mise run test-examples`, and a weekly run adds the ones that need the network.

```bash
mise run example <topic>       # run one, starting its services first
mise run test-examples         # run every example that needs no network
```

To add one, follow [CONTRIBUTING.md](CONTRIBUTING.md) (or the add-example skill). The table below is generated from [`manifest.toml`](manifest.toml) by `mise run gen`; edit the manifest, not the table.

<!-- >>> hello-agentic:examples -->
There are no examples yet. Add one with the add-example skill; [CONTRIBUTING.md](CONTRIBUTING.md) has the skeleton.
<!-- <<< hello-agentic:examples -->
