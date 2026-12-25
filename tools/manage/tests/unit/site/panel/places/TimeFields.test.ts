// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// One picture's time fields: date, time of day and zone, each held once left, and the nudges.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import type { Held } from "../../../../../src/site/panel/pictures/model.ts";
import { spotOf } from "../../../../../src/site/panel/places/model.ts";
import { clockOf, dateOf, TimeFields } from "../../../../../src/site/panel/places/TimeFields.tsx";

const pic = (facts: Record<string, unknown>, files = true): Picture =>
  ({
    id: "/p/a.jpg",
    where: "local",
    facts,
    ...(files ? { stack: { files: [{ file: "/p/a.jpg" }], facts } } : {}),
  }) as unknown as Picture;

afterEach(cleanup);

const draw = (picture: Picture) => {
  const onHold = vi.fn<(edits: readonly Held[], words: string) => void>();
  const onDone = vi.fn<() => void>();
  const drawn = render(createElement(TimeFields, { spot: spotOf(picture), onHold, onDone }));
  return { onHold, onDone, drawn };
};

describe("a picture's time fields", { tags: ["smoke"] }, () => {
  test("read a time of day and a date as people type them", () => {
    expect(clockOf("9:05")).toBe("09:05:00");
    expect(clockOf("13:05:07")).toBe("13:05:07");
    expect(clockOf("24:00")).toBeUndefined();
    expect(clockOf("noon")).toBeUndefined();
    expect(dateOf("2024-12-24")).toBe("2024-12-24");
    expect(dateOf("2024-02-30")).toBeUndefined();
    expect(dateOf("24/12/2024")).toBeUndefined();
  });

  test("hold a new date, time and zone once left; the same again holds nothing", () => {
    const { onHold, onDone } = draw(pic({ taken: "2024-12-24 10:00:00", zone: "-03:00" }));
    const clock = screen.getByLabelText("Time of day");
    fireEvent.blur(clock);
    expect(onHold).not.toHaveBeenCalled();
    fireEvent.change(clock, { target: { value: "9:30" } });
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "−02:00" } });
    fireEvent.keyDown(clock, { key: "Enter" });
    expect(onHold).toHaveBeenCalledWith(
      [
        {
          title: "Time set for a.jpg",
          edit: { files: ["/p/a.jpg"], set: { taken: "2024-12-24 09:30:00", zone: "-02:00" } },
        },
      ],
      "Time set for a.jpg",
    );
    expect(onDone).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2024-12-25" } });
    fireEvent.blur(screen.getByLabelText("Date"));
    expect(onHold.mock.calls[1]?.[0][0]?.edit.set).toEqual({
      taken: "2024-12-25 09:30:00",
      zone: "-02:00",
    });
  });

  test("say how to write a time or zone that isn't one", () => {
    const { onHold } = draw(pic({ taken: "2024-12-24 10:00:00" }));
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "soon" } });
    fireEvent.keyDown(screen.getByLabelText("Zone"), { key: "Enter" });
    expect(screen.getByRole("alert").textContent).toBe("Write an offset such as −03:00.");
    fireEvent.change(screen.getByLabelText("Time of day"), { target: { value: "late" } });
    fireEvent.blur(screen.getByLabelText("Time of day"));
    expect(screen.getByRole("alert").textContent).toBe("Write a time such as 13:05.");
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "" } });
    fireEvent.blur(screen.getByLabelText("Date"));
    expect(screen.getByRole("alert").textContent).toBe("Pick a date.");
    expect(onHold).not.toHaveBeenCalled();
  });

  test("nudge by a minute or an hour, and show a time held elsewhere", () => {
    const { onHold, drawn } = draw(pic({ taken: "2024-12-24 23:30:00", zone: "-03:00" }));
    fireEvent.click(screen.getByRole("button", { name: "Move +1 h" }));
    expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toEqual({ taken: "2024-12-25 00:30:00" });
    fireEvent.click(screen.getByRole("button", { name: "Move −1 m" }));
    expect(onHold.mock.calls[1]?.[0][0]?.edit.set).toEqual({ taken: "2024-12-24 23:29:00" });
    drawn.rerender(
      createElement(TimeFields, {
        spot: spotOf(pic({ taken: "2024-12-25 00:30:00", zone: "-03:00" })),
        onHold,
      }),
    );
    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("2024-12-25");
  });

  test("with no time, only typing one in; with nowhere to write, nothing", () => {
    draw(pic({}));
    expect(screen.getByRole("button", { name: "Move +1 m" })).toHaveProperty("disabled", true);
    cleanup();
    const { onHold } = draw(pic({ taken: "2024-12-24 10:00:00" }, false));
    expect(screen.getByRole("group", { name: "Time" })).toHaveProperty("disabled", true);
    expect(onHold).not.toHaveBeenCalled();
  });
});
