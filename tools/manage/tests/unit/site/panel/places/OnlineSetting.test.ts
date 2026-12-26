// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Looking places up online, as a setting, over a stand-in tool: on and off, the account name,
// what it says when lookups are out, and when the tool can't answer.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    // Off, the name can still be put right, and stays off.
    expect(box).toHaveProperty("disabled", false);
    fireEvent.change(box, { target: { value: "mark" } });
    await act(async () => fireEvent.blur(box));
    expect(puts.at(-1)).toEqual({ account: "mark" });
    expect(tick).toMatchObject({ checked: false, disabled: false });
    fireEvent.change(box, { target: { value: "" } });
    await act(async () => fireEvent.blur(box));
    expect(puts.at(-1)).toEqual({ account: null });
    // Without a name again, it reads as off and the name can be typed.
    expect(tick).toMatchObject({ checked: false, disabled: true });
    expect(box).toHaveProperty("disabled", false);
    expect(screen.getByText("Add an account name to look places up online.")).toBeTruthy();
  });

  test("a name typed is kept on Enter, and when the screen closes with it unkept", async () => {
    state = { ...state, account: "m", state: "on" };
    const view = render(createElement(PlacesOnline));
    const box = await screen.findByLabelText("GeoNames account name");
    await waitFor(() => expect(box).toHaveProperty("disabled", false));
    fireEvent.change(box, { target: { value: "mark" } });
    // Enter that picks a word while composing text is the keyboard's.
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    fireEvent.keyDown(box, { key: "a" });
    expect(puts).toEqual([]);
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }));
    expect(puts).toEqual([{ account: "mark" }]);
    // Closed (Escape, Back) with a name typed and the box never left: kept then.
    fireEvent.change(box, { target: { value: "mark_k" } });
    view.unmount();
    await waitFor(() => expect(puts.at(-1)).toEqual({ account: "mark_k" }));
    // Its answer, and a refusal, come to nothing shown.
    fails = true;
    const again = render(createElement(OnlineSetting));
    again.unmount();
  });

  test("says when the place service can't be reached", async () => {
    state = { ...state, state: "unreachable", account: "m" };
    await draw();
    expect(screen.getByText("Offline: showing places on this machine")).toBeTruthy();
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
    // Nothing in it can be used yet, but the read can be asked again.
    expect(screen.getByLabelText("GeoNames account name")).toHaveProperty("disabled", true);
    fails = false;
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByLabelText("GeoNames account name")).toHaveProperty("disabled", false);
    await act(async () => {
      cleanup();
      render(createElement(OnlineSetting));
    });
    fails = true;
    await act(async () => fireEvent.click(screen.getByRole("checkbox")));
    expect(screen.getByRole("alert").textContent).toBe("The tool stopped.");
  });

  test("two quick saves go in the order made, the second after the first has answered", async () => {
    state = { ...state, account: "m", state: "on" };
    await draw();
    const order: string[] = [];
    const answers: (() => void)[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      const body = String(init?.body);
      order.push(`asked ${body}`);
      await new Promise<void>((r) => {
        answers.push(r);
      });
      order.push(`answered ${body}`);
      state = { ...state, ...(JSON.parse(body) as Record<string, unknown>) };
      return Response.json(state);
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /Look places up online/ }));
    const box = screen.getByLabelText("GeoNames account name");
    fireEvent.change(box, { target: { value: "n" } });
    fireEvent.blur(box);
    await act(async () => {
      await Promise.resolve();
    });
    // The second waits its turn: it isn't sent until the first has answered.
    expect(order).toEqual(['asked {"off":true}']);
    await act(async () => answers[0]?.());
    await waitFor(() => expect(order).toHaveLength(3));
    expect(order.slice(1)).toEqual(['answered {"off":true}', 'asked {"account":"n"}']);
    await act(async () => answers[1]?.());
    await waitFor(() => expect(order).toHaveLength(4));
  });
});
