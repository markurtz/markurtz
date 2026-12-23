// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Each kind of row's editor, as parts register them.
import { describe, expect, test } from "vitest";
import { editorOf, editRows } from "../../../../src/site/panel/registry.ts";

/** An editor that draws nothing. */
const Editor = () => null;

describe("row editors", { tags: ["smoke"] }, () => {
  test("a registered kind has its editor; others have none", () => {
    editRows(["text", "note"], Editor);
    expect(editorOf("text")).toBe(Editor);
    expect(editorOf("note")).toBe(Editor);
    expect(editorOf("gear")).toBeUndefined();
  });
});
