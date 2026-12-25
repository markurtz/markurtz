// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A page's life read while the tool can't be reached: the parts that use it stay hidden, and
// nothing is left unhandled.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { useLife } from "../../../../../src/site/panel/life/parts.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const Shows = () => createElement("p", null, useLife("/about/", "s1") ? "known" : "unknown");

describe("a page's life offline", { tags: ["smoke"] }, () => {
  test("is unknown, and the read that failed is caught", async () => {
    const reads: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      reads.push(url);
      return Promise.reject(new Error("offline"));
    });
    render(createElement(Shows));
    await waitFor(() => expect(reads).toHaveLength(1));
    expect(await screen.findByText("unknown")).toBeTruthy();
  });
});
