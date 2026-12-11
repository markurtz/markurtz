// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client Worker's tests: the Hono app called directly, in Node, with an in-memory bucket and
// KV namespace (tests/fakes.ts). Node has the same Web Crypto the Worker uses, so tokens are
// signed and checked by the real code.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
