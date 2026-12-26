// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The panel's routes for Changes, Undo, Publish and History, on a scratch repository with a
// stand-in gh: each answers as the panel reads it, and an Undo over a changed file is a 409.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Hono } from "hono";
import { stampOf } from "../../../src/site/document.ts";
import { heldDir } from "../../../src/app/albums/held.ts";
import { localDir } from "../../../src/catalog/records.ts";
import { tickedDir } from "../../../src/sync/ticked.ts";
import { siteApiOf } from "../../../src/site/routes.ts";
import { InputError } from "../../../src/shared/job.ts";
import { localStorage } from "../../../src/storage.ts";
import { git, RECORD, type Repo, scratchRepo, TALK, write } from "../../helpers/repo.ts";

/** Two commits, by their whole ids, as a deploy's note names them. */
const ABC = `abc1234${"0".repeat(33)}`;

const START = {
  "page.yaml": "title: Mark Kurtz\nsummary: Hi.\n",
  "site.yaml": "labels:\n  orgs: [mit]\n  talks:\n    kind: [talk]\n",
  "about/page.yaml": "title: About\n",
  [`${TALK}/page.yaml`]:
    "title: A talk\ndate: 2026-10\ntags: [talk]\nfacts:\n  venue: A hall\n  org: mit\n",
  [`${TALK}/media.yaml`]: RECORD(0),
};

let repo: Repo;
let app: Hono;
let saves: string;
let staged: string;

/** Calls a route as the panel does. */
const call = async (path: string, body?: unknown) => {
  const res = await app.request(`/api/site${path}`, {
    method: body === undefined ? "GET" : path === "/page" ? "PUT" : "POST",
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> & unknown[] };
};

beforeEach(() => {
  repo = scratchRepo(START);
  vi.stubEnv("MEDIA_SITE", join(repo.root, "apps/web"));
  saves = join(mkdtempSync(join(tmpdir(), "manage-saves-")), "saves.jsonl");
  staged = mkdtempSync(join(tmpdir(), "manage-staged-"));
  app = new Hono()
    .route(
      "/api/site",
      siteApiOf({
        content: repo.content,
        run: repo.run,
        host: () => localStorage(mkdtempSync(join(tmpdir(), "manage-host-"))),
        staged,
        saves,
      }),
    )
    .onError((error, c) =>
      c.json({ error: error.message }, error instanceof InputError ? 400 : 500),
    );
  repo.answer((args) => {
    if (args[1] === "list") return { out: "[]" };
    if (args[1] === "create") return { out: "https://github.com/markurtz/markurtz/pull/9\n" };
    if (args[1] === "view") return { out: JSON.stringify({ state: "CLOSED" }) };
    return undefined;
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Waits for Publish to end, asking as the panel does. */
const settled = async (): Promise<Record<string, unknown>> => {
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- asked until it ends
    const now = (await call("/publish")).body;
    if (now["state"] !== "running") return now;
    // oxlint-disable-next-line no-await-in-loop -- as above
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe("the panel's live routes", { tags: ["smoke"] }, () => {
  test("a page made and a Publish taken back go in Activity, in words", async () => {
    const made = await call("/new", {
      kind: "talk",
      title: "Fresh notes",
      facts: { date: "2026-11" },
    });
    expect(made.body).toMatchObject({ ok: true });
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    git(repo.root, "commit", "--quiet", "-am", "content: update About");
    git(repo.root, "push", "--quiet", "origin", "HEAD:main");
    const merged = git(repo.root, "rev-parse", "HEAD").trim();
    repo.answer((args) => {
      if (args[1] === "view")
        return {
          out: JSON.stringify({
            state: "MERGED",
            title: "content: update About",
            mergeCommit: { oid: merged },
          }),
        };
      if (args[1] === "list") return { out: "[]" };
      if (args[1] === "create") return { out: "https://github.com/markurtz/markurtz/pull/11\n" };
      return undefined;
    });
    // What goes back is read first, sending nothing; a number that isn't one is refused.
    expect((await call("/publish/take-back/9")).body).toEqual({
      number: 9,
      title: "content: update About",
      files: [{ file: "about/page.yaml", added: false }],
    });
    expect((await call("/publish/take-back/x")).status).toBe(400);
    expect((await call("/publish/take-back", { number: 9 })).body).toMatchObject({ number: 11 });
    const seen = (await call("/activity")).body as unknown as { kind: string; what: string }[];
    expect(seen.slice(0, 2).map((h) => [h.kind, h.what])).toEqual([
      ["took back", "Take back: content: update About"],
      ["made", "Fresh notes"],
    ]);
  });

  test("a pull request's number that isn't a whole number above zero is refused, asking nothing", async () => {
    let asked = 0;
    repo.answer(() => {
      asked += 1;
      return undefined;
    });
    const bad = ["0", "-1", "1.5", "x", "1e3x", "%20"];
    const answers = await Promise.all(
      bad.flatMap((n) => [call(`/publish/take-back/${n}`), call(`/published/${n}`)]),
    );
    expect(answers.map((a) => [a.status, a.body])).toEqual(
      answers.map(() => [400, { error: "a pull request's number" }]),
    );
    const sent = await Promise.all(
      [0, -1, 1.5, "9", undefined].map((number) => call("/publish/take-back", { number })),
    );
    expect(sent.map((a) => a.status)).toEqual([400, 400, 400, 400, 400]);
    expect(asked).toBe(0);
  });

  test("Needs you's pages with pictures to read; a line's undo needs its stamp", async () => {
    const pages = (await call("/needs/pages")).body as unknown as Record<string, string>[];
    expect(pages).toContainEqual({ album: "about", address: "/about/", title: "About" });
    for (const page of pages) expect(Object.keys(page)).toEqual(["album", "address", "title"]);
    const undo = await call("/changes/undo", {
      file: "media.yaml",
      said: { kind: "pictures", how: "added", ns: [1] },
    });
    expect([undo.status, undo.body["error"]]).toEqual([
      400,
      "a change's undo needs the file's stamp",
    ]);
    const late = await call("/changes/undo", {
      file: "about/media.yaml",
      stamp: "old",
      said: { kind: "pictures", how: "added", ns: [1] },
    });
    expect(late.status).toBe(409);
  });

  test("Changes lists what differs, with its checks and what's staged; Undo puts it back", async () => {
    expect((await call("/changes")).body).toMatchObject({
      changes: [],
      failed: [],
      warnings: [],
      staged: 0,
    });
    // A write through the panel is noted for History.
    const page = (await call("/page?address=/about/")).body as unknown as { stamp: string };
    await call("/page", {
      address: "/about/",
      stamp: page.stamp,
      edits: [{ path: ["title"], value: "About me" }],
    });
    const { body } = await call("/changes");
    expect(body["changes"]).toMatchObject([
      { folder: "about", files: [{ file: "about/page.yaml", how: "changed" }] },
    ]);
    const stamp = stampOf("title: About me\n");
    expect(
      (await call("/changes/undo", { file: "about/page.yaml", stamp: "old", path: ["title"] }))
        .status,
    ).toBe(409);
    expect((await call("/changes/undo", { file: "about/page.yaml", path: ["title"] })).status).toBe(
      400,
    );
    const undone = await call("/changes/undo", { file: "about/page.yaml", stamp, path: ["title"] });
    expect(undone).toEqual({ status: 200, body: [] });
    expect(readFileSync(join(repo.content, "about/page.yaml"), "utf8")).toBe("title: About\n");
    write(repo.content, { "page.yaml": "title: Home\n", "lab/new/page.yaml": "title: New\n" });
    expect(
      (await call("/changes/undo", { file: "lab/new/page.yaml", stamp: stampOf("title: New\n") }))
        .body,
    ).toHaveLength(1);
    // Undo all checks every file first: one changed since leaves them all.
    const files = [{ file: "page.yaml", stamp: stampOf("title: Home\n") }];
    expect(
      (await call("/changes/undo-all", { files: [{ file: "page.yaml", stamp: "old" }] })).status,
    ).toBe(409);
    expect((await call("/changes/undo-all", { files })).body).toEqual([]);
    expect(readFileSync(join(repo.content, "page.yaml"), "utf8")).toBe(START["page.yaml"]);
  });

  test("Undo all that meets a file written after its check says so, as a clash", async () => {
    write(repo.content, {
      "lab/new/page.yaml": "title: New\n",
      "page.yaml": "title: Home\n",
    });
    // The new page is written again as Home goes back: after the check, before its own turn.
    const racing = new Hono()
      .route(
        "/api/site",
        siteApiOf({
          content: repo.content,
          run: (program, args, options) => {
            if (args[0] === "restore")
              write(repo.content, { "lab/new/page.yaml": "title: New, typed since\n" });
            return repo.run(program, args, options);
          },
          host: () => localStorage(mkdtempSync(join(tmpdir(), "manage-host-"))),
          staged,
          saves,
        }),
      )
      .onError((error, c) => c.json({ error: error.message }, 500));
    const res = await racing.request("/api/site/changes/undo-all", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        files: [
          { file: "lab/new/page.yaml", stamp: stampOf("title: New\n") },
          { file: "page.yaml", stamp: stampOf("title: Home\n") },
        ],
      }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "lab/new/page.yaml changed since Changes was read" });
    // The words typed since stay; Home, undone before them, is as live has it.
    expect(readFileSync(join(repo.content, "lab/new/page.yaml"), "utf8")).toBe(
      "title: New, typed since\n",
    );
    expect(readFileSync(join(repo.content, "page.yaml"), "utf8")).toBe(START["page.yaml"]);
  });

  test("Undo all that git can't do says git's reason, not a clash", async () => {
    write(repo.content, { "page.yaml": "title: Home\n" });
    const broken = new Hono()
      .route(
        "/api/site",
        siteApiOf({
          content: repo.content,
          run: (program, args, options) =>
            args[0] === "restore"
              ? Promise.resolve({ code: 1, out: "", err: "fatal: the index is locked" })
              : repo.run(program, args, options),
          host: () => localStorage(mkdtempSync(join(tmpdir(), "manage-host-"))),
          staged,
          saves,
        }),
      )
      .onError((error, c) => c.json({ error: error.message }, 500));
    const res = await broken.request("/api/site/changes/undo-all", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ files: [{ file: "page.yaml", stamp: stampOf("title: Home\n") }] }),
    });
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: string }).error).toContain("the index is locked");
    expect(readFileSync(join(repo.content, "page.yaml"), "utf8")).toBe("title: Home\n");
  });

  test("where this copy stands against main, and the button that brings it up to date", async () => {
    expect((await call("/catch-up")).body).toEqual({ state: "current" });
    expect((await call("/catch-up", {})).body).toEqual({ state: "current" });
    git(repo.root, "remote", "set-url", "origin", join(tmpdir(), "no-such-origin.git"));
    const refused = await call("/catch-up", {});
    expect(refused.status).toBe(502);
    expect(refused.body["error"]).toMatch(/git fetch/);
    git(repo.root, "update-ref", "-d", "refs/remotes/origin/main");
    expect((await call("/catch-up")).status).toBe(502);
  });

  test("Publish runs once at a time and says how it ended; a pull request's standing; History", async () => {
    expect((await call("/publish")).body).toEqual({ state: "idle" });
    expect((await call("/publish", { files: [{ file: "" }] })).status).toBe(400);
    expect((await call("/publish", {})).status).toBe(202);
    expect((await call("/publish", {})).status).toBe(409);
    expect(await settled()).toEqual({
      state: "failed",
      message: "nothing differs from what's live",
    });
    // A picture staged for the talk goes up first, said as it goes.
    write(repo.content, {
      "about/page.yaml": "title: About me\n",
      [`${TALK}/media.yaml`]: RECORD(1),
    });
    const key = `${TALK}/01/480-0a1b2c30.webp`;
    mkdirSync(dirname(join(staged, key)), { recursive: true });
    writeFileSync(join(staged, key), key);
    // Settings changed too: every page is checked.
    write(repo.content, { "site.yaml": `${START["site.yaml"]}  places: []\n` });
    expect((await call("/changes")).body).toMatchObject({ staged: 1, failed: [] });
    // The talk's picture waits for Publish; a page with none staged, or none named, has none.
    expect((await call(`/staged?page=${TALK}`)).body).toEqual({ numbers: [1] });
    expect((await call("/staged")).body).toEqual({ numbers: [] });
    write(repo.content, { "site.yaml": START["site.yaml"] });
    // What the panel showed, then moved: refused, and nothing sent.
    await call("/publish", { files: [{ file: "site.yaml", stamp: "old" }] });
    expect(await settled()).toEqual({
      state: "failed",
      message: expect.stringMatching(/Changes moved since you looked/),
    });
    await call("/publish", {});
    expect(await settled()).toMatchObject({
      state: "done",
      published: { number: 9, branch: expect.stringMatching(/^content\//) },
    });
    expect((await call("/published/9")).body).toEqual({ state: "closed" });
    // A Publish that worked whose line History can't write still ends done, and says why.
    write(repo.content, { "about/page.yaml": "title: About me, again\n" });
    renameSync(saves, `${saves}.kept`);
    mkdirSync(saves);
    await call("/publish/clear", {});
    await call("/publish", {});
    expect(await settled()).toMatchObject({
      state: "done",
      published: { number: 9 },
      unlogged: expect.stringMatching(/EISDIR/),
    });
    rmSync(saves, { recursive: true });
    renameSync(`${saves}.kept`, saves);
    // Its result seen, the run is put aside, so the next Publish starts afresh.
    expect((await call("/publish/clear", {})).body).toEqual({ state: "idle" });
    expect((await call("/publish")).body).toEqual({ state: "idle" });
    // Merged: main is fetched once, so Changes reads against it; once more when it is live.
    const fetches = () => repo.calls.filter((c) => c === "git fetch --quiet").length;
    const fetched = fetches();
    const answering = (live: boolean) =>
      repo.answer((args) => {
        if (args[1] === "view")
          return { out: JSON.stringify({ state: "MERGED", mergeCommit: { oid: ABC } }) };
        if (String(args[1]).includes("/statuses"))
          return { out: JSON.stringify(live ? [{ description: `Live content ${ABC}` }] : []) };
        if (args[0] === "api") return { out: JSON.stringify([{ id: 1 }]) };
        return undefined;
      });
    answering(false);
    expect((await call("/published/9")).body).toEqual({ state: "merged", live: false });
    expect((await call("/published/9")).body).toEqual({ state: "merged", live: false });
    expect(fetches()).toBe(fetched + 1);
    answering(true);
    expect((await call("/published/9")).body).toEqual({ state: "merged", live: true });
    expect((await call("/published/9")).body).toEqual({ state: "merged", live: true });
    expect(fetches()).toBe(fetched + 2);
    expect((await call("/published/x")).status).toBe(400);
    repo.answer(() => ({ code: 1, err: "HTTP 502" }));
    expect((await call("/published/9")).status).toBe(502);
    repo.answer(() => ({ out: "not json" }));
    expect((await call("/published/9")).status).toBe(500);
    const history = (await call("/history?address=/about/")).body as unknown as { kind: string }[];
    expect(history.map((h) => h.kind)).toEqual(["publish", "commit"]);
    // Activity: that Publish and the talk's record's runs; Needs you: nothing here.
    // A save of a page since taken away keeps its address as its name.
    writeFileSync(
      saves,
      `${JSON.stringify({ at: "2020-01-01T00:00:00Z", folder: "gone", fields: ["title"] })}\n`,
      { flag: "a" },
    );
    write(repo.content, {
      [`${TALK}/media.yaml`]: `${RECORD(1).replace("runs: []\n", "")}runs:\n  - at: '2021-01-01T00:00:00Z'\n    command: media sync\n`,
    });
    const activity = (await call("/activity")).body as unknown as Record<string, string>[];
    expect(activity.map((h) => [h["kind"], h["title"]])).toEqual([
      ["publish", undefined],
      ["sync", "A talk"],
      ["save", "/gone/"],
    ]);
    expect((await call("/needs")).body).toEqual([]);
    expect((await call("/history?address=/nowhere/")).body).toEqual([]);
  });
});

/** The new page's files as Changes shows them. */
const shown = async () =>
  (
    (await call("/changes")).body["changes"] as {
      folder: string;
      files: { file: string; stamp?: string }[];
    }[]
  )
    .find((p) => p.folder === "lab/new")
    ?.files.map((f) => Object.assign({ file: f.file }, f.stamp ? { stamp: f.stamp } : {})) ?? [];
/** The deleted lines Activity shows. */
const deleted = async () =>
  (
    (await call("/activity")).body as unknown as { kind: string; trash?: string; what: string }[]
  ).filter((h) => h.kind === "deleted");

describe("a new page taken away in Changes", { tags: ["regression"] }, () => {
  const NEW = {
    "lab/new/page.yaml": "title: New\n",
    "lab/new/media.yaml": RECORD(0),
    "lab/new/notes.md": "Notes.\n",
  };
  test("goes as a whole, kept in the trash, and Activity puts it back", async () => {
    write(repo.content, NEW);
    const files = await shown();
    expect(files.map((f) => f.file)).toEqual(Object.keys(NEW).toSorted());
    // Only the page as Changes showed it: a file left out, or one changed since, is a 409.
    expect(
      (await call("/changes/delete-page", { folder: "lab/new", files: files.slice(1) })).status,
    ).toBe(409);
    const after = await call("/changes/delete-page", { folder: "lab/new", files });
    expect(after.status).toBe(200);
    expect(await shown()).toEqual([]);
    expect(() => readFileSync(join(repo.content, "lab/new/page.yaml"))).toThrow(/ENOENT/u);
    const [line] = await deleted();
    expect(line).toMatchObject({ what: "New", trash: expect.any(String) });
    expect((await call("/changes/put-back", { trash: line?.trash })).status).toBe(200);
    for (const [file, text] of Object.entries(NEW))
      expect(readFileSync(join(repo.content, file), "utf8")).toBe(text);
    // Put back once: the line no longer offers it, and a second try is refused.
    expect((await deleted())[0]?.trash).toBeUndefined();
    expect((await call("/changes/put-back", { trash: line?.trash })).status).toBe(400);
  });

  test("a page on the site, Home, or a name outside the trash is refused", async () => {
    write(repo.content, { "about/extra.md": "x\n" });
    const files = [{ file: "about/extra.md", stamp: stampOf("x\n") }];
    expect((await call("/changes/delete-page", { folder: "about", files })).status).toBe(400);
    expect(readFileSync(join(repo.content, "about/page.yaml"), "utf8")).toBe("title: About\n");
    expect(readFileSync(join(repo.content, "about/extra.md"), "utf8")).toBe("x\n");
    expect((await call("/changes/put-back", { trash: "../saves.jsonl" })).status).toBe(400);
    // Only a name the trash gives: never "." or "..", which name the folders above a copy.
    const before = readdirSync(repo.content, { recursive: true }).toSorted();
    const refused = ["..", ".", "...", "saves.jsonl"].map((trash) =>
      call("/changes/put-back", { trash }),
    );
    for (const res of await Promise.all(refused)) expect(res.status).toBe(400);
    expect(readdirSync(repo.content, { recursive: true }).toSorted()).toEqual(before);
    // A page taken away here has no page to delete: its Undo puts it back instead.
    rmSync(join(repo.content, "about/page.yaml"));
    const gone = [{ file: "about/extra.md", stamp: stampOf("x\n") }, { file: "about/page.yaml" }];
    expect(
      (await call("/changes/delete-page", { folder: "about", files: gone })).body["error"],
    ).toBe("about has no page to delete");
  });

  test("a put back over a file that is there again is refused, leaving both", async () => {
    write(repo.content, NEW);
    await call("/changes/delete-page", { folder: "lab/new", files: await shown() });
    write(repo.content, { "lab/new/page.yaml": "title: Again\n" });
    const [line] = await deleted();
    const refused = await call("/changes/put-back", { trash: line?.trash });
    expect(refused).toMatchObject({
      status: 400,
      body: { error: expect.stringContaining("lab/new/page.yaml") },
    });
    expect(readFileSync(join(repo.content, "lab/new/page.yaml"), "utf8")).toBe("title: Again\n");
    expect((await deleted())[0]?.trash).toBe(line?.trash);
  });

  test("a record put back as live has it starts its ticked list again from it", async () => {
    const list = join(tickedDir(), `${encodeURIComponent(TALK)}.json`);
    const tick = (): void => {
      mkdirSync(tickedDir(), { recursive: true });
      writeFileSync(list, JSON.stringify({ stamp: "s", ticked: [{ name: "new.jpg" }] }));
    };
    // A picture staged since: the record has it, the list ticks it.
    for (const undo of [
      (stamp: string) => call("/changes/undo", { file: `${TALK}/media.yaml`, stamp }),
      (stamp: string) =>
        call("/changes/undo-all", { files: [{ file: `${TALK}/media.yaml`, stamp }] }),
    ]) {
      write(repo.content, { [`${TALK}/media.yaml`]: RECORD(1) });
      tick();
      // oxlint-disable-next-line no-await-in-loop -- one undo at a time
      expect((await undo(stampOf(RECORD(1)))).status).toBe(200);
      expect(readFileSync(join(repo.content, TALK, "media.yaml"), "utf8")).toBe(RECORD(0));
      // The list is gone, so the next read starts it from the page as live has it.
      expect(existsSync(list)).toBe(false);
    }
    // Another file's undo leaves the list alone.
    tick();
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    await call("/changes/undo", { file: "about/page.yaml", stamp: stampOf("title: About me\n") });
    expect(existsSync(list)).toBe(true);
    // A file of a record's name that is no item's has no list to start again.
    write(repo.content, { "about/media.yaml": "kind: talk\n" });
    const stray = await call("/changes/undo", {
      file: "about/media.yaml",
      stamp: stampOf("kind: talk\n"),
    });
    expect(stray.status).toBe(200);
    expect(existsSync(list)).toBe(true);
  });

  test("Undo and Undo all keep a new file in the trash too", async () => {
    write(repo.content, {
      "lab/one/page.yaml": "title: One\n",
      "lab/two/page.yaml": "title: Two\n",
    });
    await call("/changes/undo", { file: "lab/one/page.yaml", stamp: stampOf("title: One\n") });
    await call("/changes/undo-all", {
      files: [{ file: "lab/two/page.yaml", stamp: stampOf("title: Two\n") }],
    });
    const lines = await deleted();
    expect(lines.map((l) => l.what).toSorted()).toEqual(["Two", "page.yaml · One"]);
    for (const l of lines)
      // oxlint-disable-next-line no-await-in-loop -- one put back at a time
      await call("/changes/put-back", { trash: l.trash });
    expect(readFileSync(join(repo.content, "lab/one/page.yaml"), "utf8")).toBe("title: One\n");
    expect(readFileSync(join(repo.content, "lab/two/page.yaml"), "utf8")).toBe("title: Two\n");
  });
});

/** The ticked list and the held edits kept for a page, by its folder. */
const kept = (folder: string): string[] => [
  join(tickedDir(), `${encodeURIComponent(folder)}.json`),
  join(heldDir(join(localDir(), "settings.yaml")), `${encodeURIComponent(folder)}.json`),
];
/** Keeps a ticked list and held edits for a page. */
const keep = (folder: string): void => {
  for (const file of kept(folder)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ stamp: "s", ticked: [{ name: "a.jpg" }], held: [] }));
  }
};
/** The stamp of a plan a route gives. */
const planOf = async (path: string) => (await call(path)).body["stamp"] as string;

describe("what this machine keeps for a page follows it", { tags: ["regression"] }, () => {
  const address = `/${TALK}/`;

  test("a rename moves its ticked list and held edits to the new address", async () => {
    keep(TALK);
    const stamp = await planOf(`/rename?address=${encodeURIComponent(address)}&slug=the-talk`);
    expect((await call("/rename", { address, slug: "the-talk", stamp })).status).toBe(200);
    const to = TALK.replace("a-talk", "the-talk");
    expect(kept(TALK).map((f) => existsSync(f))).toEqual([false, false]);
    expect(kept(to).map((f) => existsSync(f))).toEqual([true, true]);
  });

  test("a delete keeps the page in the trash, Activity puts it back, and its lists go", async () => {
    keep(TALK);
    const stamp = await planOf(`/delete?address=${encodeURIComponent(address)}`);
    expect((await call("/delete", { address, stamp })).status).toBe(200);
    expect(existsSync(join(repo.content, TALK))).toBe(false);
    expect(kept(TALK).map((f) => existsSync(f))).toEqual([false, false]);
    const [line] = await deleted();
    expect(line).toMatchObject({ what: "A talk", trash: expect.any(String) });
    expect((await call("/changes/put-back", { trash: line?.trash })).status).toBe(200);
    expect(readFileSync(join(repo.content, TALK, "page.yaml"), "utf8")).toBe(
      START[`${TALK}/page.yaml`],
    );
    expect(readFileSync(join(repo.content, TALK, "media.yaml"), "utf8")).toBe(RECORD(0));
  });

  test("a new page deleted in Changes takes its lists with it", async () => {
    const folder = "lab/projects/new";
    write(repo.content, { [`${folder}/page.yaml`]: "title: New\n" });
    keep(folder);
    const files = [{ file: `${folder}/page.yaml`, stamp: stampOf("title: New\n") }];
    expect((await call("/changes/delete-page", { folder, files })).status).toBe(200);
    expect(kept(folder).map((f) => existsSync(f))).toEqual([false, false]);
  });
});
