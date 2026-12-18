// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The job tray: running jobs with their bars and Stop, the last few finished, and History.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { JobView } from "../../../src/page/api.ts";
import { JobTray } from "../../../src/page/JobTray.tsx";
import { type Call, fakeBrowser, job, show, tidyPage } from "../../helpers/page.ts";

let calls: Call[];

beforeEach(() => {
  calls = fakeBrowser({ "POST /jobs/1/stop": () => [200, { stopped: true }] });
});

afterEach(tidyPage);

const tray = (jobs: JobView[]) => {
  const onHistory = vi.fn<() => void>();
  show(createElement(JobTray, { jobs, onHistory }));
  return onHistory;
};

describe("the job tray", { tags: ["smoke"] }, () => {
  test("says when nothing runs, and opens the history", () => {
    const onHistory = tray([]);
    expect(screen.getByText("Nothing running.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    expect(onHistory).toHaveBeenCalled();
  });

  test("shows the last three finished, once each by title", () => {
    tray([
      job(5, "done"),
      job(4, "failed", "no exiftool"),
      job(3, "stopped", "stopped"),
      job(2, "failed"),
      { ...job(1, "done"), title: "Job 5" },
    ]);
    expect(screen.getByText("Done")).toBeTruthy();
    expect(screen.getByText("Failed: no exiftool")).toBeTruthy();
    expect(screen.getByText("Stopped: stopped")).toBeTruthy();
    expect(screen.queryByText("Failed")).toBeNull();
  });

  test("while jobs run: each with its bar, one finished beside them, and Stop", async () => {
    tray([job(1, "running", "a.jpg"), { ...job(4, "running"), total: 0 }, job(2, "failed")]);
    const bar = screen.getByRole("progressbar", { name: "Job 1" }) as HTMLProgressElement;
    expect([bar.value, bar.max]).toEqual([1, 2]);
    expect(screen.getByText("1 of 2 · a.jpg")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Job 4" }).hasAttribute("value")).toBe(false);
    expect(screen.getByText("Working")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Stop" })[0] as HTMLElement);
    await waitFor(() => expect(calls.map((c) => c.path)).toContain("/jobs/1/stop"));
  });
});
