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
  test("where, the next Sync, and a status as what the next Sync does, with or without why", () => {
    render(createElement(WhereMark, { where: "cloud" }));
    expect(screen.getByTitle("Site only").textContent).toBe("Site only");
    render(createElement(SyncMark, { mark: "leaving" }));
    expect(screen.getByText("Leaving").className).toBe("sync-mark leaving");
    render(createElement(StatusMark, { status: "changed", why: ["re-edited", "new alt"] }));
    // A change shows as its kind; Blocked in its own color; nothing to do shows nothing.
    expect(screen.getByText("Edited").title).toBe("re-edited, new alt");
    expect(screen.getByText("Edited").className).toBe("badge pending");
    render(createElement(StatusMark, { status: "blocked", why: [] }));
    expect(screen.getByText("Blocked").className).toBe("badge blocked");
    expect(screen.getByText("Blocked").hasAttribute("title")).toBe(false);
    const { container } = render(createElement(StatusMark, { status: "public" }));
    expect(container.innerHTML).toBe("");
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
