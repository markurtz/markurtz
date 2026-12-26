// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Setup for a project whose code works from the repo's root, as the Site manager does: it
// reads and writes the site's content by its path from there. Each
// test file starts in the root, wherever Vitest was started.
import { REPO } from "./fs.ts";

process.chdir(REPO);
