// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The names of site.yaml's orgs, as the Experience entries give them.
import { afterEach, describe, expect, test, vi } from "vitest";
import { siteWithOrgs } from "../../../../../src/site/panel/fields/orgs.ts";
import * as entries from "../../../../../src/site/panel/structure/api.ts";

vi.mock("../../../../../src/site/panel/structure/api.ts", async (real) => ({
  ...(await real<typeof entries>()),
  readEntries: vi.fn<typeof entries.readEntries>(),
}));

type Read = Awaited<ReturnType<typeof entries.readEntries>>;

/** What the list reads: each role's folder and title. */
const roles = (...list: readonly (readonly [string, string])[]): Read =>
  ({
    kinds: ["experience"],
    entries: list.map(([folder, title]) => ({
      folder: `professional/experience/${folder}`,
      title,
    })),
  }) as unknown as Read;

/** Settings with a list of orgs. */
const RAW = { labels: { orgs: ["personal", "acme", "burst", "draft"] } };

/** The orgs' names, as a form's settings give them. */
const orgWords = async (): Promise<Readonly<Record<string, string>>> =>
  (await siteWithOrgs(RAW)).labels.get("orgs")?.words ?? {};

afterEach(() => {
  vi.resetAllMocks();
});

describe("the orgs' names", { tags: ["sanity"] }, () => {
  test("are each role's title by its folder, a role with no title yet left as its id", async () => {
    vi.mocked(entries.readEntries).mockResolvedValue(
      roles(["acme", "Acme Corp"], ["draft", ""], ["blank", "  "]),
    );
    expect(await orgWords()).toEqual({ personal: "Personal", acme: "Acme Corp" });
  });

  test("are read once for the forms that ask together, and afresh for the next form", async () => {
    const first = Promise.withResolvers<Read>();
    vi.mocked(entries.readEntries).mockReturnValueOnce(first.promise);
    const both = [orgWords(), orgWords()];
    expect(entries.readEntries).toHaveBeenCalledOnce();
    first.resolve(roles(["acme", "Acme"]));
    expect((await both[1])?.["acme"]).toBe("Acme");
    // A role renamed since: the next form reads it as it is now.
    vi.mocked(entries.readEntries).mockResolvedValue(roles(["acme", "Acme Corp"]));
    expect((await orgWords())["acme"]).toBe("Acme Corp");
    expect(entries.readEntries).toHaveBeenCalledTimes(2);
  });

  test("are none when the roles can't be read, and read again the next time", async () => {
    vi.mocked(entries.readEntries).mockRejectedValueOnce(new Error("offline"));
    expect(await orgWords()).toEqual({});
    vi.mocked(entries.readEntries).mockResolvedValue(roles(["acme", "Acme"]));
    expect((await orgWords())["acme"]).toBe("Acme");
  });
});

describe("the settings with the orgs' names", { tags: ["sanity"] }, () => {
  test("give each org its role's name, one whose role has no title yet none", async () => {
    vi.mocked(entries.readEntries).mockResolvedValue(
      roles(["acme", "Acme Corp"], ["burst", "Burst"], ["draft", ""]),
    );
    const site = await siteWithOrgs(RAW);
    expect(site.labels.get("orgs")?.words).toEqual({
      personal: "Personal",
      acme: "Acme Corp",
      burst: "Burst",
    });
  });

  test("are as read when site.yaml lists no orgs", async () => {
    const site = await siteWithOrgs({ labels: {} });
    expect(site.labels.get("orgs")).toBeUndefined();
    expect(entries.readEntries).not.toHaveBeenCalled();
  });
});
