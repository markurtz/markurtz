// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Where work was done: a card's role chip, and which job a post was written in.
import { describe, expect, test } from "vitest";
import { pageContext } from "../../../src/lib/html";
import { postRole, roleChip } from "../../../src/lib/roles";

describe("roleChip and postRole", { tags: ["sanity"] }, () => {
  const ctx = pageContext("professional/software/");

  test("a role's chip names it and links to its card; my own work has none", () => {
    expect(roleChip(ctx, "neural-magic")).toEqual({
      href: "../../professional/#neural-magic",
      label: "Neural Magic",
    });
    expect(roleChip(ctx, "washu")?.label).toBe("Washington University in St. Louis");
    expect(roleChip(ctx, "personal")).toBeUndefined();
    expect(roleChip(ctx, undefined)).toBeUndefined();
  });

  test("a professional post goes to the job its year falls in, the later one on a shared year", () => {
    expect(postRole({ date: "2024-06-18", section: "professional" })).toBe("neural-magic");
    expect(postRole({ date: "2025-01-30", section: "professional" })).toBe("red-hat");
    expect(postRole({ date: "2018-05-30", section: "professional" })).toBe("burst");
    expect(postRole({ date: "2019-05", section: "professional" })).toBe("neural-magic");
  });

  test("a lab or studio post has no job", () => {
    expect(postRole({ date: "2021-04-11", section: "lab" })).toBeUndefined();
  });

  test("a post's own job wins over its date; personal has none", () => {
    expect(postRole({ date: "2025-01-30", section: "professional", org: "neural-magic" })).toBe(
      "neural-magic",
    );
    expect(postRole({ date: "2021-04-11", section: "lab", org: "burst" })).toBe("burst");
    expect(
      postRole({ date: "2024-06-18", section: "professional", org: "personal" }),
    ).toBeUndefined();
  });
});
