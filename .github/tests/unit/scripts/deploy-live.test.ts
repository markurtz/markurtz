// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What is live on markurtz.com, from the notes on production's deploys, the note a deploy leaves,
// and what deploy after deploy reads from them.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { main } from "../../../scripts/deploy.mjs";
import { captureConsole } from "@markurtz/testing/console";
import { commitAll, gitIn, readIn, tempDir, writeIn } from "@markurtz/testing/fs";
import {
  API,
  command,
  LIST,
  TALK,
  buildRoot,
  fakeGithub,
  sha,
  site,
  type Deploy,
  type Options,
  type Run,
} from "../../helpers/deploy";

/** The note a deploy leaves of the content commit it put live. */
const liveNote = (content: string): string => `Live content ${content}`;

// No test writes a run's summary unless it names a file for one.
beforeEach(() => {
  vi.stubEnv("GITHUB_STEP_SUMMARY", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/** A GitHub that answers every request with one status, and counts the requests. */
const answering = (status: number) => {
  let count = 0;
  const get = (async () => {
    count++;
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  return { get, asked: () => count };
};

/**
 * A site whose main has four content commits, each changing its own file, and which commit the
 * script finds live with a GitHub: `changed` at the newest commit lists the files that differ from
 * what is live, so the list tells which commit that is.
 */
const history = () => {
  const { cwd, release, head } = site();
  const add = (name: string): string => {
    writeIn(cwd, `apps/web/src/content/${name}.yaml`, "x\n");
    const commit = commitAll(cwd, `content: ${name}`);
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", commit);
    return commit;
  };
  const [third, fourth] = [add("a"), add("b")];
  const [A, B] = ["apps/web/src/content/a.yaml", "apps/web/src/content/b.yaml"];
  const live = async (get: typeof fetch, wait?: number) => {
    const printed = captureConsole();
    const { code, out } = await command(["changed"], {
      cwd,
      get,
      token: "t",
      repo: "o/r",
      ...(wait !== undefined && { wait }),
    });
    const files = printed.log.join("\n").split("\n").slice(1).join(" ");
    const found =
      out["deploy"] === "false"
        ? "fourth"
        : { [B]: "third", [`${A} ${B}`]: "head", [`${A} ${B} ${TALK}`]: "release" }[files];
    return { code, found, errors: printed.error };
  };
  return { cwd, release, head, third, fourth, live };
};

/** A GitHub whose deploys, newest first, each note one commit's content as live. */
const statuses = (notes: string[]) =>
  fakeGithub({
    [LIST]: notes.map((_, i) => ({ id: notes.length - i, sha: sha("a") })),
    ...Object.fromEntries(
      notes.map((note, i) => [
        `GET ${API}/${notes.length - i}/statuses?per_page=100`,
        [{ description: liveNote(note) }],
      ]),
    ),
  });

describe("what is live, from production's deploy history", { tags: ["sanity"] }, () => {
  test("the content the newest deploy with a live note put live, skipping the rest", async () => {
    const { head, third, live } = history();
    const { get, asked } = fakeGithub({
      [LIST]: [
        { id: 4, sha: sha("d") },
        { id: 3, sha: sha("c") },
        { id: 2, sha: sha("b") },
        { id: 1, sha: sha("a") },
      ],
      // A deploy whose content waited: green, with no note. A note is read only in its own form.
      [`GET ${API}/4/statuses?per_page=100`]: [
        { state: "success" },
        { state: "in_progress", description: `${liveNote(head)} more` },
        { state: "in_progress", description: "Live content abc" },
        { state: "in_progress", description: 7 },
      ],
      [`GET ${API}/3/statuses?per_page=100`]: [
        { state: "success", description: "" },
        { state: "in_progress", description: liveNote(third) },
      ],
      [`GET ${API}/2/statuses?per_page=100`]: [{ description: liveNote(head) }],
    });
    expect(await live(get)).toMatchObject({ code: 0, found: "third" });
    expect(asked).toHaveLength(3);
    expect(asked[0]).toBe(`${LIST} Bearer t`);
  });

  test("the newest release when no deploy has a note, reading the newest hundred in one page", async () => {
    const { live } = history();
    const answers: Record<string, unknown> = {
      [LIST]: Array.from({ length: 100 }, (_, i) => ({ id: i, sha: sha("e") })),
    };
    for (let i = 0; i < 100; i++)
      answers[`GET ${API}/${i}/statuses?per_page=100`] = [{ description: "Deployed" }];
    const { get, asked } = fakeGithub(answers);
    expect(await live(get)).toMatchObject({ code: 0, found: "release" });
    expect(asked.filter((a) => a.startsWith(LIST))).toHaveLength(1);
    expect(asked).toHaveLength(101);
    expect(await live(fakeGithub({ [LIST]: [] }).get)).toMatchObject({ found: "release" });
  });

  test("tries each read again, and stops when the history still can't be read", async () => {
    const { third, live } = history();
    let fails = 2;
    const { get: answer } = fakeGithub({
      [LIST]: [{ id: 1, sha: sha("a") }],
      [`GET ${API}/1/statuses?per_page=100`]: [{ description: liveNote(third) }],
    });
    const flaky = (async (url: string, init?: RequestInit) =>
      fails-- > 0 ? new Response(null, { status: 502 }) : answer(url, init)) as typeof fetch;
    expect(await live(flaky, 0)).toMatchObject({ code: 0, found: "third" });
    const down = answering(502);
    const stopped = await live(down.get, 0);
    expect(stopped.code).toBe(1);
    expect(stopped.errors[0]).toMatch(/^::error::Can't read production's deploys: .*answered 502/);
    expect(down.asked()).toBe(5);
  });

  test("an answer that another try can't change is asked for once", async () => {
    const { live } = history();
    const { get, asked } = fakeGithub({});
    expect((await live(get, 0)).errors[0]).toMatch(
      /Can't read production's deploys: .*answered 404/,
    );
    expect(asked).toHaveLength(1);
    const denied = answering(401);
    expect((await live(denied.get, 0)).errors[0]).toMatch(/answered 401/);
    expect(denied.asked()).toBe(1);
  });

  test("reads past a note off main, to the newest one on main", async () => {
    const { cwd, release, head, third, fourth, live } = history();
    gitIn(cwd, "checkout", "-q", "-b", "release/v1.0", release);
    writeIn(cwd, TALK, "title: On the branch\n");
    const off = commitAll(cwd, "content: on the branch");
    gitIn(cwd, "checkout", "-q", fourth);
    const some = statuses([off, third, head]);
    expect(await live(some.get)).toMatchObject({ found: "third" });
    expect(some.asked).toHaveLength(3);
    // With every note off main, the newest release is what is live.
    const none = statuses([off, off]);
    expect(await live(none.get)).toMatchObject({ found: "release" });
    expect(none.asked).toHaveLength(3);
  });

  test("the Site manager reads the note in the form it is written, from one pattern", () => {
    const upkeep = readFileSync(resolve("tools/manage/src/catalog/upkeep.ts"), "utf8");
    const form = /LIVE_NOTE = \/(\^Live content [^/]+\$)\//.exec(upkeep)?.[1] ?? "no pattern";
    expect(new RegExp(form).exec(liveNote(sha("a")))?.[1]).toBe(sha("a"));
    // Publish reads the note with that pattern, and holds no copy of its own.
    const publish = readFileSync(resolve("tools/manage/src/site/publish.ts"), "utf8");
    expect(publish).toMatch(/import \{[^}]*\bLIVE_NOTE\b[^}]*\} from "\.\.\/catalog\/upkeep\.ts";/);
    expect(publish).not.toContain("Live content ");
  });
});

/** Runs `note`, as workers.yml does: what went wrong at the last try, or "". */
const noteLive = async (content: string, options: Options): Promise<string> => {
  const printed = captureConsole();
  const code = await main(["note", content], options);
  return code === 0 ? "" : printed.error.join("\n");
};

describe("the note of what is live", { tags: ["sanity"] }, () => {
  const find = `GET ${API}?environment=cloudflare-production&sha=${sha("f")}&per_page=1`;
  const options = { token: "t", repo: "o/r", sha: sha("f"), runUrl: "https://run", wait: 0 };

  test("notes the content on the run's own deployment", async () => {
    const posted: unknown[] = [];
    const { get, asked } = fakeGithub({ [find]: [{ id: 9 }], [`POST ${API}/9/statuses`]: {} });
    const spy = (async (url: string, init: RequestInit = {}) => {
      if (init.method === "POST") posted.push(JSON.parse(String(init.body)));
      return get(url, init);
    }) as typeof fetch;
    expect(await noteLive(sha("1"), { ...options, get: spy })).toBe("");
    expect(posted).toEqual([
      { state: "in_progress", description: liveNote(sha("1")), log_url: "https://run" },
    ]);
    expect(asked).toEqual([`${find} Bearer t`, `POST ${API}/9/statuses Bearer t`]);
  });

  test("sends its note as JSON", async () => {
    const sent: Record<string, string>[] = [];
    const { get } = fakeGithub({ [find]: [{ id: 9 }], [`POST ${API}/9/statuses`]: {} });
    const spy = (async (url: string, init: RequestInit = {}) => {
      sent.push(init.headers as Record<string, string>);
      return get(url, init);
    }) as typeof fetch;
    expect(await noteLive(sha("1"), { ...options, get: spy })).toBe("");
    expect(sent[0]).not.toHaveProperty("content-type");
    expect(sent[1]).toMatchObject({
      accept: "application/vnd.github+json",
      authorization: "Bearer t",
      "content-type": "application/json",
    });
  });

  test("tries again, and says what went wrong at the last try", async () => {
    const none = fakeGithub({ [find]: [] });
    expect(await noteLive(sha("1"), { ...options, get: none.get })).toContain(
      `production has no deployment for ${sha("f")}`,
    );
    expect(none.asked).toHaveLength(5);
    const refused = fakeGithub({ [find]: [{ id: 9 }] });
    expect(await noteLive(sha("1"), { ...options, get: refused.get })).toContain("answered 404");
  });
});

/**
 * Production's deploys in a row, as workers.yml runs them: each reads what is live from the notes,
 * builds, and notes its content when the site deployed.
 */
const onMain = (cwd: string, commit: string) =>
  spawnSync("git", ["merge-base", "--is-ancestor", commit, "origin/main"], { cwd }).status === 0;

const inARow =
  (cwd: string, run: Run, notes: string[]) =>
  async (options: Deploy = {}) => {
    const live = notes.find((commit) => onMain(cwd, commit));
    const root = await buildRoot({ run, cwd, tmp: tempDir(), ...(live && { live }), ...options });
    if (root.site && root.content) notes.unshift(root.content);
    return root;
  };

describe("what is live, deploy after deploy", { tags: ["sanity"] }, () => {
  test("paused deploys in a row keep the live content", async () => {
    captureConsole();
    const { cwd, run, built, release } = site();
    const deploy = inARow(cwd, run, [release]);
    expect((await deploy({ paused: true })).content).toBe(release);
    expect((await deploy({ paused: true })).content).toBe(release);
    expect((await deploy({ paused: true, contentOnly: true })).site).toBe(false);
    expect(built).toEqual(["export const code = 1; First", "export const code = 1; First"]);
    expect((await deploy()).content).not.toBe(release);
    expect(built.at(-1)).toBe("export const code = 1; Second");
  });

  test("content that waited is tried again by a rerun", async () => {
    captureConsole();
    const { cwd, run, built, release, head } = site();
    let flaky = true;
    const once: Run = (cmd, args, opts) => {
      if (
        flaky &&
        cmd === "mise" &&
        args[1] === "build" &&
        readIn(opts.cwd, TALK).includes("Second")
      ) {
        flaky = false;
        throw new Error("the network dropped");
      }
      return run(cmd, args, opts);
    };
    const notes = [release];
    const deploy = inARow(cwd, once, notes);
    expect(await deploy({ contentOnly: true })).toMatchObject({
      site: false,
      waiting: { reason: "build" },
    });
    expect(notes).toEqual([release]);
    expect(await deploy({ contentOnly: true })).toMatchObject({ site: true, content: head });
    expect(notes).toEqual([head, release]);
    expect(built.at(-1)).toBe("export const code = 1; Second");
  });

  test("a release-branch deploy keeps the live content, and the Sunday after puts main's live", async () => {
    captureConsole();
    const { cwd, run, built, release, head } = site();
    const notes = [release];
    const deploy = inARow(cwd, run, notes);
    gitIn(cwd, "checkout", "-q", "-b", "release/v1.0", release);
    writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 3;\n");
    commitAll(cwd, "fix: on the branch");
    expect((await deploy()).content).toBe(release);
    gitIn(cwd, "checkout", "-q", head);
    expect((await deploy()).content).toBe(head);
    expect(notes).toEqual([head, release, release]);
    expect(built).toEqual(["export const code = 1; First", "export const code = 1; Second"]);
  });
});
