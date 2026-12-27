// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A client gallery's Page screen over the tool's own routes and a gallery folder: its rows,
// edited through the page's row screens and written into gallery.yaml at once; a page laid out
// the old way, or with edits waiting, shown as Convert leaves it until Convert is pressed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { Jobs } from "../../../../src/app/jobs.ts";
import { draftsFile, keepDraft } from "../../../../src/app/page/drafts.ts";
import { appOf, KEY_COOKIE } from "../../../../src/app/server.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import type { GalleryLayout } from "../../../../src/site/clients/layout.ts";
import { GalleryPage, readLayout, yamlTurn } from "../../../../src/site/panel/layout.tsx";
import type { Picture } from "../../../../src/app/albums/types.ts";
import { registerStructure } from "../../../../src/site/panel/structure/index.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { scratch } from "../../../helpers/media.ts";
import { EMPTY as NO_LOCAL, saveLocal } from "../../../helpers/settings.ts";

registerStructure();

const LEE = "studio/clients/lee";
const KEY = "launch-key";
const PORT = 5195;
const caches = new Caches();
const tool = new CachedExifTool(caches);

let local = "";
let folder = "";
let file = "";
/** Routes that answer with a failure, by method and path. */
let failing = new Set<string>();
/** The gallery's photos as the tool reads them, when a test says; else its folder's. */
let photos: Picture[] | undefined;

const LONG =
  "title: Lee wedding # theirs\nintro: Welcome!\nblocks:\n  - {id: hi, type: note, text: Hi., at: {after: p1}}\n";

beforeEach(() => {
  // The gallery's photos are read from the local client store, which refuses to run under CI.
  vi.stubEnv("CI", "");
  const d = scratch();
  local = join(d, "settings.yaml");
  folder = join(d, "Lee wedding");
  file = join(folder, "gallery.yaml");
  mkdirSync(folder);
  saveLocal({ ...NO_LOCAL, albums: { [LEE]: [{ path: folder }] } }, local);
  failing = new Set();
  photos = undefined;
  const app = appOf({
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
    jobs: new Jobs(() => ({ dev: false })),
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
  });
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api", "");
    if (failing.has(`${init?.method ?? "GET"} ${path.split("?")[0]}`))
      return Promise.resolve(new Response("oops", { status: 502, statusText: "Bad Gateway" }));
    if (photos && path.startsWith("/albums/media"))
      return Promise.resolve(Response.json({ pictures: photos, offline: [] }));
    return app.request(`/api${path}`, {
      ...init,
      headers: {
        ...(init?.headers as Record<string, string>),
        host: `127.0.0.1:${PORT}`,
        cookie: `${KEY_COOKIE}=${KEY}`,
      },
    });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** Draws the Page screen over the gallery as it is now; Back is heard. */
const draw = async (): Promise<{ back: string[] }> => {
  const heard = { back: [] as string[] };
  const first: GalleryLayout = await readLayout(LEE);
  render(
    createElement(GalleryPage, {
      path: LEE,
      title: "Lee wedding",
      first,
      onBack: () => heard.back.push("back"),
    }),
  );
  await settled();
  return heard;
};

/** Waits for Everything else to count the gallery's photos, read after the page draws. */
const settled = async (): Promise<void> => {
  await waitFor(() =>
    expect(document.querySelector("[data-card='rest']")?.textContent ?? "photos").toMatch(
      /picture|Hidden|photos/,
    ),
  );
};

const region = (): HTMLElement => screen.getByRole("region", { name: "Page of Lee wedding" });

const NEEDS = "Add pictures to the page first: a section takes them by day, place or tag.";

/** Adds a row with the page's Add form. */
const add = (kind: string, field: string, value: string): void => {
  fireEvent.click(within(region()).getByRole("button", { name: "Add to the page" }));
  const form = within(region()).getByRole("form", { name: "Add to the page" });
  fireEvent.click(within(form).getByRole("radio", { name: kind }));
  fireEvent.change(within(form).getByLabelText(field), { target: { value } });
  fireEvent.click(within(form).getByRole("button", { name: kind }));
};

describe("a gallery's page, in the short form", { tags: ["smoke"] }, () => {
  test("its rows step to their screens, and each change is written into gallery.yaml", async () => {
    writeFileSync(file, "title: Lee wedding # theirs\nbody:\n  - text: Welcome!\n");
    const heard = await draw();
    expect(document.activeElement?.textContent).toBe("Page of Lee wedding");
    const rows = within(region()).getByRole("region", { name: "What can change on this page" });
    fireEvent.click(within(rows).getByRole("button", { name: /^Text/ }));
    const words = await screen.findByRole("textbox");
    expect(document.activeElement?.tagName).toBe("H3");
    fireEvent.change(words, { target: { value: "Welcome, both!" } });
    fireEvent.blur(words);
    await waitFor(() => expect(readFileSync(file, "utf8")).toContain("- text: Welcome, both!"));
    expect(readFileSync(file, "utf8")).toContain("title: Lee wedding # theirs");
    expect(await screen.findByText("Written to gallery.yaml.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to the page" }));
    // The row stepped back from takes the focus.
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/Text/));
    fireEvent.click(within(region()).getByRole("button", { name: "Back to Lee wedding" }));
    expect(heard.back).toEqual(["back"]);
  });

  test("a section on a page by time takes a rule of its photos, never a guessed Scene; and words", async () => {
    writeFileSync(file, "body:\n  - text: Welcome!\n");
    await draw();
    // No photo yet gives it nothing to go by: said, and nothing written (a Scene guessed from the
    // title would name a tag no photo has, which stops the next Send).
    fireEvent.click(within(region()).getByRole("button", { name: "Add to the page" }));
    const form = within(within(region()).getByRole("form", { name: "Add to the page" }));
    fireEvent.click(form.getByRole("radio", { name: "Section" }));
    fireEvent.change(form.getByLabelText("Title"), { target: { value: "Cake" } });
    expect(await form.findByText(NEEDS)).toBeTruthy();
    expect((form.getByRole("button", { name: "Section" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.submit(within(region()).getByRole("form", { name: "Add to the page" }));
    expect(readFileSync(file, "utf8")).toBe("body:\n  - text: Welcome!\n");
    fireEvent.click(form.getByRole("button", { name: "Cancel" }));
    cleanup();
    // A section whose Scene no photo has says so at once, on the page and on its own screen, as
    // Send would stop on it.
    writeFileSync(file, "body:\n  - section: Cake\n    scene:\n      - Cake\n");
    await draw();
    expect(await screen.findByText(/^Cake: no photo has the scene tag “Cake” yet\./)).toBeTruthy();
    fireEvent.click(
      within(
        within(region()).getByRole("region", { name: "What can change on this page" }),
      ).getByRole("button", { name: "Cake" }),
    );
    await screen.findByRole("button", { name: "Back to the page" });
    expect(await screen.findByText(/^Cake: no photo has the scene tag “Cake” yet\./)).toBeTruthy();
    cleanup();
    // Laid out as written, a section holds what is written into it.
    writeFileSync(file, "flow: written\nbody:\n  - text: Welcome!\n");
    await draw();
    add("Section", "Title", "Cake");
    await waitFor(() => expect(readFileSync(file, "utf8")).toMatch(/- section: Cake\n$/));
    fireEvent.click(await screen.findByRole("button", { name: "Back to the page" }));
    add("Text", "Words", "Cake next.");
    await waitFor(() => expect(readFileSync(file, "utf8")).toContain("- text: Cake next."));
    fireEvent.click(await screen.findByRole("button", { name: "Back to the page" }));
    add("Note", "Words", "Yum.");
    await waitFor(() => expect(readFileSync(file, "utf8")).toContain("- note: Yum."));
  });

  test("two moves in a row are each made from the page the one before left", async () => {
    writeFileSync(file, "flow: written\nbody:\n  - text: One\n  - text: Two\n  - text: Three\n");
    await draw();
    fireEvent.click(document.querySelectorAll(".k-row")[1] as HTMLElement);
    const down = await screen.findByRole("button", { name: "Move down" });
    // The second is pressed before the first is written, while the row is still shown first: it
    // asks for the place the row has by then, so it isn't moved back.
    fireEvent.click(down);
    fireEvent.click(down);
    expect(await screen.findByText("Written to gallery.yaml.")).toBeTruthy();
    expect(readFileSync(file, "utf8")).toMatch(/text: Two\n\s+- text: One\n\s+- text: Three/);
  });

  test("the way back from a row isn't kept once the page is off the screen", async () => {
    writeFileSync(file, "title: Lee wedding\nbody:\n  - text: Welcome!\n");
    const first = await readLayout(LEE);
    const onRow = vi.fn<(back: (() => void) | undefined) => void>();
    const drawn = render(
      createElement(GalleryPage, {
        path: LEE,
        title: "Lee wedding",
        first,
        onBack: () => {},
        around: { head: null, onRow },
      }),
    );
    await settled();
    fireEvent.click(screen.getByRole("button", { name: /^Text/ }));
    await screen.findByRole("textbox");
    expect(onRow).toHaveBeenLastCalledWith(expect.any(Function));
    drawn.unmount();
    expect(onRow).toHaveBeenLastCalledWith(undefined);
  });

  test("a detail written by the screen around it doesn't make the page's next write a clash", async () => {
    writeFileSync(file, "title: Lee wedding\nbody:\n  - text: Welcome!\n");
    const first = await readLayout(LEE);
    const turn = { current: yamlTurn() };
    const page = (from: GalleryLayout) =>
      createElement(GalleryPage, {
        path: LEE,
        title: "Lee wedding",
        first: from,
        onBack: () => {},
        around: { head: null },
        turn,
      });
    const drawn = render(page(first));
    await settled();
    // The gallery's own screen writes a detail into the same file, in the same turn.
    const res = await fetch("/_manage/api/clients/details", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: LEE, stamp: first.stamp, set: { place: "Lakeside" } }),
    });
    turn.current.stamp = ((await res.json()) as { stamp: string }).stamp;
    expect(turn.current.stamp).not.toBe(first.stamp);
    fireEvent.click(screen.getByRole("button", { name: /^Text/ }));
    const words = await screen.findByRole("textbox");
    fireEvent.change(words, { target: { value: "Welcome, both!" } });
    fireEvent.blur(words);
    expect(await screen.findByText("Written to gallery.yaml.")).toBeTruthy();
    expect(readFileSync(file, "utf8")).toMatch(/Welcome, both![\s\S]*place: Lakeside/);
    // The page's write moves the turn on, for the screen's next detail.
    expect(turn.current.stamp).toBe((await readLayout(LEE)).stamp);
    // Read again after a change outside, the page starts from that version; one read that is
    // not the turn's is passed by.
    const stale = { ...first, stamp: "an older read" };
    drawn.rerender(page(stale));
    writeFileSync(file, `${readFileSync(file, "utf8")}date: 2026-06-14\n`);
    const fresh = await readLayout(LEE);
    turn.current.stamp = fresh.stamp;
    drawn.rerender(page(fresh));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Welcome, all!" } });
    fireEvent.blur(screen.getByRole("textbox"));
    await waitFor(() => expect(readFileSync(file, "utf8")).toContain("Welcome, all!"));
    expect(readFileSync(file, "utf8")).toContain("date: 2026-06-14");
  });

  test("a file changed outside is read again; a write refused says why", async () => {
    writeFileSync(file, "body:\n  - text: Welcome!\n");
    await draw();
    writeFileSync(file, "body:\n  - text: Changed outside.\n");
    fireEvent.click(within(region()).getByRole("button", { name: /^Text/ }));
    const words = await screen.findByRole("textbox");
    fireEvent.change(words, { target: { value: "Mine." } });
    fireEvent.blur(words);
    expect(await screen.findByText(/changed outside the Site manager/)).toBeTruthy();
    expect(readFileSync(file, "utf8")).toContain("Changed outside.");
    failing.add("PUT /clients/layout");
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Again." } });
    fireEvent.blur(screen.getByRole("textbox"));
    expect((await screen.findByRole("alert")).textContent).toBe("Bad Gateway");
  });

  test("an empty page has its Top and Everything else; a row with no screen says that", async () => {
    await draw();
    expect(within(region()).getByRole("button", { name: /^Layout and cover/ })).toBeTruthy();
    expect(region().querySelector("[data-card='rest']")?.textContent).toContain("Everything else");
    cleanup();
    writeFileSync(file, "flow: written\nbody:\n  - section: A\n  - media: [1]\n    id: run\n");
    await draw();
    fireEvent.click(within(region()).getByRole("button", { name: /^(Pictures|Media|Run)/ }));
    expect(
      await screen.findByText("This part is edited in a later version of the panel."),
    ).toBeTruthy();
  });

  test("with no folder, one unplugged, or a file that doesn't read, says so", async () => {
    writeFileSync(file, "title: [unclosed\n");
    await draw();
    expect(within(region()).getByRole("alert").textContent).toContain("gallery.yaml can't be read");
    cleanup();
    saveLocal({ ...NO_LOCAL, albums: { [LEE]: [{ path: join(folder, "gone") }] } }, local);
    await draw();
    expect(region().textContent).toContain("isn't plugged in");
    cleanup();
    saveLocal(NO_LOCAL, local);
    await draw();
    expect(region().textContent).toContain("Attach its folder");
  });
});

describe("a page to convert", { tags: ["smoke"] }, () => {
  test("is shown as Convert leaves it, with where the old file is kept; Convert writes it", async () => {
    writeFileSync(file, LONG);
    await draw();
    const part = within(region()).getByRole("region", { name: "Convert this page" });
    expect(part.textContent).toContain("lays its page out the old way");
    expect(part.textContent).toContain(join(folder, "gallery.old.yaml"));
    expect(region().textContent).toContain("The page as Convert leaves it:");
    expect(within(region()).queryByRole("button", { name: /Add a section/ })).toBeNull();
    expect(readFileSync(file, "utf8")).toBe(LONG);
    fireEvent.click(within(part).getByRole("button", { name: "Convert" }));
    expect(await screen.findByText("Converted. The page can be edited here now.")).toBeTruthy();
    expect(readFileSync(join(folder, "gallery.old.yaml"), "utf8")).toBe(LONG);
    expect(readFileSync(file, "utf8")).toContain("body:");
    expect(region().textContent).toContain(
      `Copies of the files as they were before Convert: ${join(folder, "gallery.old.yaml")}.`,
    );
    expect(within(region()).queryByRole("region", { name: "Convert this page" })).toBeNull();
    // Its question gone, the focus is back on the heading.
    expect(document.activeElement?.textContent).toBe("Page of Lee wedding");
  });

  test("lists the edits waiting and those that no longer fit; Discard asks first", async () => {
    keepDraft(local, LEE, {
      base: "old",
      edits: [
        { op: "intro", title: "Intro", text: "Hello." },
        { op: "remove-section", title: "Gone section", id: "nope" },
      ],
    });
    await draw();
    const part = within(region()).getByRole("region", { name: "Convert this page" });
    expect(part.textContent).toContain("2 edits to this page, made in the old page editor, wait");
    expect(within(part).getByRole("list", { name: "Edits waiting" }).textContent).toContain(
      "Gone section",
    );
    expect(
      within(part).getByRole("list", { name: "Edits that no longer fit" }).textContent,
    ).toMatch(/^Gone section: /);
    fireEvent.click(within(part).getByRole("button", { name: "Discard the waiting edits" }));
    const ask = within(part).getByRole("group", { name: "Discard the waiting edits" });
    expect(ask.textContent).toContain("Discard these 2 edits?");
    // The question opens on its safe answer; Escape gives it, the focus back on the ask.
    const safe = within(ask).getByRole("button", { name: "Keep it" });
    expect(document.activeElement).toBe(safe);
    fireEvent.keyDown(safe, { key: "Escape" });
    expect(within(part).queryByRole("group")).toBeNull();
    expect(document.activeElement).toBe(
      within(part).getByRole("button", { name: "Discard the waiting edits" }),
    );
    fireEvent.click(within(part).getByRole("button", { name: "Discard the waiting edits" }));
    fireEvent.click(within(part).getByRole("button", { name: "Keep it" }));
    expect(within(part).queryByRole("group")).toBeNull();
    expect(existsSync(draftsFile(local))).toBe(true);
    fireEvent.click(within(part).getByRole("button", { name: "Discard the waiting edits" }));
    fireEvent.click(
      within(within(part).getByRole("group")).getByRole("button", {
        name: "Discard the waiting edits",
      }),
    );
    expect(
      await screen.findByText("Discarded. Their copy is kept beside the settings."),
    ).toBeTruthy();
    expect(readFileSync(draftsFile(local), "utf8")).toBe("{}\n");
  });

  test("one edit is said as one; one that can't be converted says why, with no Convert", async () => {
    keepDraft(local, LEE, { base: "old", edits: [{ op: "intro", title: "Intro", text: "Hi." }] });
    await draw();
    expect(region().textContent).toContain(
      "1 edit to this page, made in the old page editor, waits",
    );
    fireEvent.click(within(region()).getByRole("button", { name: "Discard the waiting edits" }));
    expect(region().textContent).toContain("Discard this edit?");
    cleanup();
    keepDraft(local, LEE, null);
    writeFileSync(
      file,
      "sections:\n  - id: a\n    rule: {scene: [A]}\nblocks:\n  - {id: n, type: note, text: x, at: {end: a}}\n  - {id: m, type: note, text: y, at: {after: p1}}\n",
    );
    await draw();
    expect(within(region()).getByRole("alert").textContent).toContain(
      "This page can't be converted, so nothing is written",
    );
    expect(within(region()).queryByRole("button", { name: "Convert" })).toBeNull();
  });
});

/** A picture with these facts. */
const pic = (id: string, given: Partial<Picture["facts"]>): Picture => {
  const facts = { who: [], what: [], scene: [], keywords: [], ...given };
  return {
    id,
    where: "local",
    standing: { state: "up", ticked: true },
    facts,
    stack: { files: [{ file: id, name: id }], standings: [], sources: [], facts },
  } as unknown as Picture;
};

describe("what Send would stop on", { tags: ["smoke"] }, () => {
  test("a rule is met by a tag at any level or a town, never a camera", async () => {
    // jsdom has no ResizeObserver, which a card's strip of pictures measures itself with.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
    photos = [pic("/f/a.jpg", { scene: ["Party|Cake"], town: "Lyon" }), pic("/f/b.jpg", {})];
    writeFileSync(
      file,
      `body:
  - section: A
    scene: [Party, "Party|Cake", Cake]
  - section: B
    who: [Party]
  - section: C
    places: [Lyon, Paris]
  - section: D
    camera: [EOS R8]
`,
    );
    await draw();
    const list = (await screen.findByText("Send stops until a photo matches each of these:"))
      .parentElement as HTMLElement;
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent?.split(/ yet|, so/)[0]),
    ).toEqual([
      "A: no photo has the scene tag “Cake”",
      "B: no photo has the who tag “Party”",
      "C: no photo was taken in Paris",
      "D: a client gallery's photos name no camera",
    ]);
  });

  test("said in words for each, and why not when the photos can't be read", async () => {
    writeFileSync(
      file,
      "body:\n  - section: Hill\n    places: [Paris]\n  - section: Kit\n    camera: [EOS R8]\n",
    );
    await draw();
    const said = (await screen.findByText("Send stops until a photo matches each of these:"))
      .parentElement?.textContent;
    expect(said).toContain("Send stops until a photo matches each of these:");
    expect(said).toContain("Hill: no photo was taken in Paris yet.");
    expect(said).toContain(
      "Kit: a client gallery's photos name no camera, so “EOS R8” matches none.",
    );
    cleanup();
    failing.add("GET /albums/media");
    await draw();
    await waitFor(() => expect(region()).toBeTruthy());
    // The read failed: it says so, and leaves the check to Send.
    expect(
      await screen.findByText(
        /^The photos can't be read to check each section has one now \(.+\)\. Send checks them itself\.$/,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Send stops/)).toBeNull();
  });
});
