// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Looking places up online, as a setting, over a stand-in tool: on and off, the account name,
// what it says when lookups are out, and when the tool can't answer.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  OnlineSetting,
  PlacesOnline,
} from "../../../../../src/site/panel/places/OnlineSetting.tsx";

let state: Record<string, unknown>;
let puts: unknown[];
let fails: boolean;

beforeEach(() => {
  state = {
    state: "off",
    account: null,
    off: false,
    credit: "Place names from GeoNames (CC BY 4.0)",
  };
  puts = [];
  fails = false;
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (fails) return Response.json({ error: "The tool stopped." }, { status: 500 });
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      puts.push(body);
      state = {
        ...state,
        ...(body["off"] === undefined ? {} : { off: body["off"] }),
        ...(body["account"] === undefined ? {} : { account: body["account"] }),
      };
      state["state"] = state["off"] || !state["account"] ? "off" : "on";
    }
    return Response.json(state);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const draw = async () => {
  await act(async () => {
    render(createElement(PlacesOnline));
  });
};

describe("looking places up online", { tags: ["smoke"] }, () => {
  test("an answer that comes after it closes is let go", async () => {
    const view = render(createElement(PlacesOnline));
    view.unmount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(puts).toEqual([]);
  });

  test("asks for an account, keeps it once left, and turns off", async () => {
    await draw();
    expect(screen.getByText("Add an account name to look places up online.")).toBeTruthy();
    expect(screen.getByText("Place names from GeoNames (CC BY 4.0)")).toBeTruthy();
    expect(screen.getByRole("button", { name: /rounded point/ })).toBeTruthy();
    // With no account name it reads as off, and can't be ticked: there is nothing to ask with.
    const tick = screen.getByRole("checkbox", { name: /Look places up online/ });
    expect(tick).toMatchObject({ checked: false, disabled: true });
    const box = screen.getByLabelText("GeoNames account name");
    fireEvent.blur(box);
    expect(puts).toEqual([]);
    fireEvent.change(box, { target: { value: " mark_k " } });
    await act(async () => fireEvent.blur(box));
    // A first name turns lookups on.
    expect(puts).toEqual([{ account: "mark_k", off: false }]);
    expect(screen.queryByText(/Add an account/)).toBeNull();
    expect(tick).toMatchObject({ checked: true, disabled: false });
    await act(async () =>
      fireEvent.click(screen.getByRole("checkbox", { name: /Look places up online/ })),
    );
    expect(puts.at(-1)).toEqual({ off: true });
    expect(box).toHaveProperty("disabled", true);
    fireEvent.change(box, { target: { value: "" } });
    await act(async () => fireEvent.blur(box));
    expect(puts.at(-1)).toEqual({ account: null });
    // Without a name again, it reads as off and the name can be typed.
    expect(tick).toMatchObject({ checked: false, disabled: true });
    expect(box).toHaveProperty("disabled", false);
    expect(screen.getByText("Add an account name to look places up online.")).toBeTruthy();
  });

  test("says when lookups resume after the limit", async () => {
    state = { ...state, state: "limit", account: "m", resumes: Date.UTC(2026, 11, 24, 20) };
    await draw();
    expect(screen.getByText(/^Online lookups resume at \d/)).toBeTruthy();
  });

  test("says why when the tool can't answer", async () => {
    fails = true;
    await draw();
    expect(screen.getByRole("alert").textContent).toBe("The tool stopped.");
    expect(screen.getByRole("group")).toHaveProperty("disabled", true);
    fails = false;
    await act(async () => {
      cleanup();
      render(createElement(OnlineSetting));
    });
    fails = true;
    await act(async () => fireEvent.click(screen.getByRole("checkbox")));
    expect(screen.getByRole("alert").textContent).toBe("The tool stopped.");
  });
});
