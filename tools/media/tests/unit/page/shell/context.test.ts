// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The shell's services, outside a shell: ones that do nothing.
import { renderHook } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { useShell } from "../../../../src/page/shell/context.ts";

describe("the shell's services", { tags: ["smoke"] }, () => {
  test("do nothing outside a shell", () => {
    const { result } = renderHook(useShell);
    expect(result.current.review({} as never)).toBeUndefined();
    expect(result.current.cloud({} as never)).toBeUndefined();
    expect(result.current.tell({ text: "hi" })).toBeUndefined();
    expect(result.current.jobs).toEqual([]);
    expect(result.current.writes).toBe(0);
  });
});
