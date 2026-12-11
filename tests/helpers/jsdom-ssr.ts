// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The unit tests' environment: jsdom's document and window, with modules built as for the server.
// Astro components render only from their server build, and a test renders a component (helpers/
// render.ts) then runs the page's script on it in the same document.
import { builtinEnvironments } from "vitest/runtime";
import type { Environment } from "vitest/runtime";

export default {
  ...builtinEnvironments.jsdom,
  name: "jsdom-ssr",
  viteEnvironment: "ssr",
} satisfies Environment;
