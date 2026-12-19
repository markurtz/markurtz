// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The shared marks: where a picture is, how the next Sync changes it, a status, a value's source.
import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SourceMark, StatusMark, SyncMark, WhereMark } from "../../../../src/page/shared/marks.tsx";
import { tidyPage } from "../../../helpers/page.ts";

afterEach(tidyPage);

describe("the marks", { tags: ["smoke"] }, () => {
  test("where, the next Sync, and a status as its state, with or without why", () => {
    render(createElement(WhereMark, { where: "cloud" }));
    expect(screen.getByTitle("Site only").textContent).toBe("Site only");
    render(createElement(SyncMark, { mark: "leaving" }));
    expect(screen.getByText("Leaving").className).toBe("sync-mark leaving");
    render(createElement(StatusMark, { status: "changed", why: ["re-edited", "new alt"] }));
    // A status shows as its state, in its group's colors.
    expect(screen.getByText("Edited").title).toBe("re-edited, new alt");
    expect(screen.getByText("Edited").className).toBe("badge next");
    render(createElement(StatusMark, { status: "public", why: [] }));
    expect(screen.getByText("Public").hasAttribute("title")).toBe(false);
  });

  test("a source, with its reason, opening its story where the caller allows", () => {
    render(createElement(SourceMark, { source: "file" }));
    expect(screen.getByTitle("From the file").tagName).toBe("SPAN");
    const onOpen = vi.fn<() => void>();
    render(createElement(SourceMark, { source: "suggested", reason: "Timeline", onOpen }));
    fireEvent.click(screen.getByRole("button", { name: "Suggested: Timeline" }));
    expect(onOpen).toHaveBeenCalled();
  });
});
