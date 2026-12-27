// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// One picture's time fields: date, time of day and zone, held when sent, and the nudges.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import type { Held } from "../../../../../src/site/panel/pictures/model.ts";
import { spotOf } from "../../../../../src/site/panel/places/model.ts";
import { TimeFields } from "../../../../../src/site/panel/places/TimeFields.tsx";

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
  test("read a time of day as people type it, and no other", () => {
    for (const [typed, taken] of [
      ["9:05", "2024-12-24 09:05:00"],
      [" 13:05:07 ", "2024-12-24 13:05:07"],
    ] as const) {
      const { onHold } = draw(pic({ taken: "2024-12-24 10:00:00" }));
      fireEvent.change(screen.getByLabelText("Time of day"), { target: { value: typed } });
      fireEvent.click(screen.getByRole("button", { name: "Set time" }));
      expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toEqual({ taken });
      cleanup();
    }
    for (const typed of ["24:00", "10:60", "10:00:60", "noon"]) {
      const { onHold } = draw(pic({ taken: "2024-12-24 10:00:00" }));
      fireEvent.change(screen.getByLabelText("Time of day"), { target: { value: typed } });
      fireEvent.click(screen.getByRole("button", { name: "Set time" }));
      expect(screen.getByRole("alert").textContent).toBe("Write a time such as 13:05.");
      expect(onHold).not.toHaveBeenCalled();
      cleanup();
    }
  });

  test("hold a typed date, time and zone when sent, and close; the same again holds nothing", () => {
    const { onHold, onDone } = draw(pic({ taken: "2024-12-24 10:00:00", zone: "-03:00" }));
    const clock = screen.getByLabelText("Time of day");
    // Leaving a field holds nothing: only Set time or Enter does.
    fireEvent.change(clock, { target: { value: "9:30" } });
    fireEvent.blur(clock);
    expect(onHold).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "−02:00" } });
    // Enter that picks a word while composing text is not Enter for the form.
    fireEvent.keyDown(clock, { key: "Enter", isComposing: true });
    fireEvent.keyDown(clock, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(clock, { key: "a" });
    expect(onHold).not.toHaveBeenCalled();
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
    expect(onDone).toHaveBeenCalledTimes(1);
    cleanup();
    // Sent as it is: nothing is held, and the fields close.
    const same = draw(pic({ taken: "2024-12-24 10:00:00", zone: "-03:00" }));
    fireEvent.click(screen.getByRole("button", { name: "Set time" }));
    expect(same.onHold).not.toHaveBeenCalled();
    expect(same.onDone).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(same.onDone).toHaveBeenCalledTimes(2);
  });

  test("a picture with no time is given one, date first, with no complaint until it is sent", () => {
    const { onHold, onDone } = draw(pic({}));
    const date = screen.getByLabelText("Date");
    fireEvent.change(date, { target: { value: "2024-12-24" } });
    fireEvent.blur(date);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Set time" }));
    expect(screen.getByRole("alert").textContent).toBe("Write a time such as 13:05.");
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Time of day"), { target: { value: "13:05" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Set time" }));
    expect(onHold.mock.calls[0]?.[0][0]?.edit).toEqual({
      files: ["/p/a.jpg"],
      set: { taken: "2024-12-24 13:05:00" },
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test("an emptied zone is taken off; a second typed as it is keeps the file's hundredths", () => {
    const { onHold } = draw(pic({ taken: "2024-12-24 10:00:00.25", zone: "-03:00" }));
    expect((screen.getByLabelText("Time of day") as HTMLInputElement).value).toBe("10:00:00");
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: " " } });
    fireEvent.keyDown(screen.getByLabelText("Zone"), { key: "Enter" });
    expect(onHold.mock.calls[0]?.[0][0]?.edit).toEqual({ files: ["/p/a.jpg"], clear: ["zone"] });
    // A new second is written as typed, to the second.
    fireEvent.change(screen.getByLabelText("Time of day"), { target: { value: "10:00:01" } });
    fireEvent.click(screen.getByRole("button", { name: "Set time" }));
    expect(onHold.mock.calls[1]?.[0][0]?.edit).toEqual({
      files: ["/p/a.jpg"],
      set: { taken: "2024-12-24 10:00:01" },
      clear: ["zone"],
    });
  });

  test("say how to write a time or zone that isn't one", () => {
    const { onHold, onDone } = draw(pic({ taken: "2024-12-24 10:00:00" }));
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "soon" } });
    fireEvent.keyDown(screen.getByLabelText("Zone"), { key: "Enter" });
    expect(screen.getByRole("alert").textContent).toBe("Write an offset such as −03:00.");
    fireEvent.change(screen.getByLabelText("Time of day"), { target: { value: "late" } });
    fireEvent.click(screen.getByRole("button", { name: "Set time" }));
    expect(screen.getByRole("alert").textContent).toBe("Write a time such as 13:05.");
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Set time" }));
    expect(screen.getByRole("alert").textContent).toBe("Pick a date.");
    expect(onHold).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  test("nudge by a minute or an hour, staying open, and show a time held elsewhere", () => {
    const { onHold, onDone, drawn } = draw(
      pic({ taken: "2024-12-24 23:30:00.40", zone: "-03:00" }),
    );
    // A zone half typed is not the nudge's to hold.
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "so" } });
    fireEvent.click(screen.getByRole("button", { name: "Move +1 h" }));
    expect(onHold.mock.calls[0]?.[0][0]?.edit).toEqual({
      files: ["/p/a.jpg"],
      set: { taken: "2024-12-25 00:30:00.40" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Move −1 m" }));
    expect(onHold.mock.calls[1]?.[0][0]?.edit.set).toEqual({ taken: "2024-12-24 23:29:00.40" });
    expect(onDone).not.toHaveBeenCalled();
    drawn.rerender(
      createElement(TimeFields, {
        spot: spotOf(pic({ taken: "2024-12-25 00:30:00", zone: "-03:00" })),
        onHold,
        onDone,
      }),
    );
    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("2024-12-25");
    expect((screen.getByLabelText("Zone") as HTMLInputElement).value).toBe("-03:00");
  });

  test("with no time, only typing one in; with nowhere to write, nothing", () => {
    const onShift = vi.fn<() => void>();
    const props = { onHold: vi.fn<() => void>(), onDone: vi.fn<() => void>(), onShift };
    render(createElement(TimeFields, { spot: spotOf(pic({})), ...props }));
    expect(screen.getByRole("button", { name: "Move +1 m" })).toHaveProperty("disabled", true);
    // Shift time is for a time there is: offered only once the picture has one.
    expect(screen.queryByRole("button", { name: "Shift or change zone" })).toBeNull();
    cleanup();
    render(
      createElement(TimeFields, { spot: spotOf(pic({ taken: "2024-12-24 10:00:00" })), ...props }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Shift or change zone" }));
    expect(onShift).toHaveBeenCalledTimes(1);
    cleanup();
    const { onHold } = draw(pic({ taken: "2024-12-24 10:00:00" }, false));
    expect(screen.getByRole("group", { name: "Time" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Set time" })).toHaveProperty("disabled", true);
    expect(onHold).not.toHaveBeenCalled();
  });
});
