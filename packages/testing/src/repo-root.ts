// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Setup for a project whose code works from the repo's root, as the media tools do: the tools
// read and write the site's content by its path from there, and their tasks run them there. Each
// test file starts in the root, wherever Vitest was started.
import { REPO } from "./fs.ts";

process.chdir(REPO);
