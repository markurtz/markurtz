// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { render } from "../../scripts/tokens";

describe("tokens", () => {
  test("tokens.css is current with design/tokens.json", () => {
    expect(render(JSON.parse(readFileSync("design/tokens.json", "utf8")))).toBe(readFileSync("src/styles/tokens.css", "utf8"));
  });
});
