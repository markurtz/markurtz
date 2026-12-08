<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Contributing an Example

An example shows one task with the public API, end to end, in as few lines as it takes. It is not a tutorial (those are guides in the docs) and not a test of edge cases (those are tests).

## What Gets In

- **One task per example**, named by the task in kebab case (`top-words`, not `example3`).
- **Public API only.** Never import a private module or a helper that hides the API being taught. Each example is standalone: argument parsing and setup are repeated on purpose, and there is no shared helper folder.
- **Self-verifying.** `main()` asserts its own results and exits non-zero when they are wrong. A run that prints the right thing but cannot fail is not an example.
- **Fast and offline by default.** Under a minute, no network. An example that needs the network sets `network = true` and runs weekly; one that needs a service lists it in `services` and `examples/compose.yaml`.

## What Gets Out

- An example that breaks and cannot be fixed within a release is marked `status = "legacy"` (still works on older releases) or `"deprecated"` (do not use), then removed in the next minor release. Agents never copy from either.
- Two examples that teach the same thing are merged.

## The Skeleton

```text
examples/<topic>/
├─ README.md     # title, purpose, the table, Run, Expected output, How it works, Next
├─ main.py       # or python/main.py, rust/, ts/, web/ when the task spans surfaces
└─ cli.md        # for a command-line example: a console transcript the runner checks
```

Every code file starts with the project's license header and a one-line docstring or comment, nothing more. The README follows this shape:

````markdown
# Top words of a file

List the most common words of a file.

| Level | Surfaces | Services | Env |
| :---- | :------- | :------- | :-- |
| intermediate | python | - | - |

## Run

```bash
mise run example top-words
```

## Expected Output

```text
the  3
```

## How It Works

1. `main.py`: reads the file, ranks the words, checks the ranking.

## Next

- [Compare two texts](../compare-texts/)
````

Then add the `[example.<topic>]` table to `manifest.toml` and run:

```bash
mise run gen                    # checks the manifest and rewrites the index
mise run example <topic>        # the example passes
```
