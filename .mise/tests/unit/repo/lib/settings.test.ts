// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Repository settings as code: `check` reads the file's shape offline,
// `drift` names each difference from GitHub, and `apply` writes the file, safe to rerun. GitHub
// is a fake on MSW.
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "smol-toml";
import { describe, expect, test } from "vitest";
import { cli, main } from "../../../../tasks/repo/lib/settings";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { repoFile, tempDir } from "@markurtz/testing/fs";
import { http, HttpResponse } from "msw";
import { server } from "@markurtz/testing/setup-node";
import { fakeGitHub } from "../../../helpers/github";

const FILE = ".github/settings.toml";

/** The settings file, as data: a test may write anything into it. */
type Settings = Record<string, unknown>;
const RENOVATE_HINT =
  "Renovate is not installed: install https://github.com/apps/renovate (choose All repositories)";

/** A settings file with this text, in a temp folder. */
const fileOf = (toml: string): string => join(tempDir({ "s.toml": toml }), "s.toml");

/** A settings file with one setting on GitHub: the repository o/r's description. */
const one = (): string => fileOf('repo = "o/r"\n\n[repository]\ndescription = "x"\n');

/** What `check` says of these settings, written as a file: each problem, without the file's name. */
const check = async (s: Settings): Promise<string[]> => {
  const file = fileOf(stringify(s));
  const printed = captureConsole();
  await main("check", file);
  return printed.error.map((line) => line.slice(`${file}: `.length));
};

const settings = (): Settings => parse(repoFile(FILE)) as unknown as Settings;

/** A path of the API that answers with a status and headers, as a limit does. */
const limited = (path: string, status: number, headers: Record<string, string>, text = "") =>
  server.use(
    http.get(`https://api.github.com${path}`, () => new HttpResponse(text, { status, headers })),
  );

/** The real file with one line changed, in a temp folder. */
const fileWith = (from: string, to: string): string =>
  join(tempDir({ "s.toml": repoFile(FILE).replace(from, to) }), "s.toml");

/** The real file with a reviewer on the release environment, who may not approve their own. */
const reviewed = (): string =>
  join(
    tempDir({
      "s.toml": repoFile(FILE)
        .replace("reviewers = []", 'reviewers = ["markurtz"]')
        .replace("prevent_self_review = false", "prevent_self_review = true"),
    }),
    "s.toml",
  );

describe("check", { tags: ["smoke"] }, () => {
  test("accepts the real settings.toml", async () => {
    expect(await check(settings())).toEqual([]);
  });

  test("names each shape error", async () => {
    const s = settings();
    s["extra"] = {};
    s["repo"] = "nope";
    s["security"] = { vulnerability_alerts: "yes" };
    s["environments"] = {
      prod: { wait: 1 },
      dev: { branches: "main", reviewers: [1], prevent_self_review: "yes" },
      none: { branches: [] },
      alone: { prevent_self_review: true },
    };
    s["rulesets"] = {
      bad: {
        target: "commit",
        include: [],
        bypass: ["anyone"],
        rules: ["merge"],
      },
      bare: { target: "tag", include: ["v*"] },
      loose: {
        target: "tag",
        include: ["v*"],
        exclude: "v0",
        rules: "update",
        bypass: "admin",
        required_status_checks: [1],
        strict: "no",
        pull_request: ["review"],
      },
    };
    s["repository"] = {
      topics: ["Has Caps"],
      security_and_analysis: { secret_scanning: "on" },
    };
    s["actions"] = { selected: "all", retention: { days: "14" } };
    s["labels"] = [
      { name: "a", color: "FFF", description: "x" },
      { name: "A", color: "ffffff" },
      { color: "ffffff", description: "x" },
    ];
    expect(await check(s)).toEqual([
      "unknown section [extra]",
      'repo must be "owner/name"',
      'repository.security_and_analysis.secret_scanning must be "enabled" or "disabled"',
      "security.vulnerability_alerts must be true or false",
      "[actions.selected] must be a table",
      "actions.retention.days must be a whole number of days",
      "environments.prod.wait is unknown",
      "environments.dev.branches must be a list of branch names",
      "environments.dev.reviewers must be a list of logins",
      "environments.dev.prevent_self_review must be true or false",
      "environments.none.branches lists no branch, so nothing could deploy: name the branches, or leave it out to allow every branch",
      "environments.alone.prevent_self_review needs a reviewer: GitHub keeps it only as part of the reviewers rule",
      "rulesets.bad.target must be branch or tag",
      "rulesets.bad.include must list refs",
      'rulesets.bad: unknown rule "merge"',
      'rulesets.bad: bypass may only be "admin"',
      "rulesets.loose.exclude must be a list of refs",
      "rulesets.loose.rules must be a list of rule names",
      "rulesets.loose.bypass must be a list",
      "rulesets.loose.required_status_checks must be a list of check names",
      "rulesets.loose.strict must be true or false",
      "rulesets.loose.pull_request must be a table",
      "repository.topics must be lowercase words joined by hyphens",
      'label "a": color must be six lowercase hex digits',
      'label "A" appears twice',
      'label "A" needs a description',
      "a label has no name",
    ]);
  });

  test("a topic that is not text is refused, though it would read as a word", async () => {
    const s = settings();
    s["repository"] = { topics: [2026] };
    expect(await check(s)).toEqual(["repository.topics must be lowercase words joined by hyphens"]);
  });

  test("a section of the wrong kind is named, and nothing inside it is read", async () => {
    const s = {
      repo: "o/r",
      repository: "mine",
      security: [true],
      actions: 1,
      environments: [],
      rulesets: "none",
      labels: { name: "a" },
    };
    expect(await check(s)).toEqual([
      "[repository] must be a table",
      "[security] must be a table",
      "[actions] must be a table",
      "[environments] must be a table",
      "[rulesets] must be a table",
      "labels must be a list of [[labels]] tables",
    ]);
    expect(
      await check({
        repo: "o/r",
        environments: { dev: 1 },
        rulesets: { main: [] },
      }),
    ).toEqual(["[environments.dev] must be a table", "[rulesets.main] must be a table"]);
  });

  test("an empty file has only the missing repo to name", async () => {
    expect(await check({})).toEqual(['repo must be "owner/name"']);
  });
});

/** The ruleset bodies an apply of a settings file sends, by name. */
const rulesetBodies = async (file?: string): Promise<Record<string, Record<string, unknown>>> => {
  captureConsole();
  withEnv({ GH_TOKEN: "t" });
  const gh = fakeGitHub();
  gh.issues.push("Dependency Dashboard");
  expect(await main("apply", file)).toBe(0);
  return Object.fromEntries(
    gh.calls
      .filter((c) => c.method === "POST" && c.path.endsWith("/rulesets"))
      .map((c) => c.body as Record<string, unknown>)
      .map((body) => [String(body["name"]), body]),
  );
};

describe("a ruleset, as it is sent", { tags: ["sanity"] }, () => {
  test("adds the required checks and pull-request rule, and lets admins bypass by PR", async () => {
    const body = (await rulesetBodies())["main"] ?? {};
    expect(body["bypass_actors"]).toEqual([
      { actor_id: 5, actor_type: "RepositoryRole", bypass_mode: "pull_request" },
    ]);
    expect(JSON.stringify(body["rules"])).toContain('"context":"CI result","integration_id":15368');
    expect(JSON.stringify(body["rules"])).toContain('"require_code_owner_review":false');
  });

  test("a tag ruleset's admins always bypass, with no checks or exclusions; one with no rules or bypass list has none", async () => {
    const { tags = {}, bare = {} } = await rulesetBodies(
      fileOf(
        'repo = "o/r"\n\n[rulesets.tags]\ntarget = "tag"\ninclude = ["v*"]\nbypass = ["admin"]\nrules = ["update"]\n\n' +
          '[rulesets.bare]\ntarget = "tag"\ninclude = ["v*"]\n',
      ),
    );
    expect(tags["rules"]).toEqual([{ type: "update" }]);
    expect(tags["conditions"]).toEqual({ ref_name: { include: ["v*"], exclude: [] } });
    expect((tags["bypass_actors"] as { bypass_mode: string }[])[0]?.bypass_mode).toBe("always");
    expect(bare["rules"]).toEqual([]);
    expect(bare["bypass_actors"]).toEqual([]);
  });
});

/**
 * What `drift` says of a repository's settings against GitHub's answer: each difference, and the
 * fields it skipped because GitHub left them out.
 */
const compared = async (
  want: Record<string, unknown>,
  live: Record<string, unknown> | null,
): Promise<{ differences: string[]; skipped: string[] }> => {
  withEnv({ GH_TOKEN: "t" });
  const gh = fakeGitHub();
  gh.issues.push("Dependency Dashboard");
  gh.store.set("/repos/o/r", live && { security_and_analysis: {}, ...live });
  const printed = captureConsole();
  const code = await main("drift", fileOf(stringify({ repo: "o/r", repository: want })));
  expect(code).toBe(printed.error.length > 0 ? 1 : 0);
  return {
    differences: printed.error.map((line) => line.replace("drift: repository: ", "")),
    skipped: printed.log.flatMap(
      (line) => /^skipped repository: (.*): the token may/.exec(line)?.[1]?.split(", ") ?? [],
    ),
  };
};

describe("what differs", { tags: ["sanity"] }, () => {
  test("lists compare without order, and a missing entry is still a difference", async () => {
    const same = await compared(
      { v: [{ context: "a" }, { context: "b" }] },
      { v: [{ context: "b" }, { context: "a" }] },
    );
    expect(same.differences).toEqual([]);
    expect((await compared({ v: ["a", "b"] }, { v: ["b", "c"] })).differences).toEqual([
      'v[0]: "b" → "a"',
      'v[1]: "c" → "b"',
    ]);
  });

  test.each([
    [{ a: 1 }, { a: 1, b: 2 }, []],
    [{ a: { b: 1 } }, { a: { b: 2 } }, ["a.b: 2 → 1"]],
    [{ a: 1 }, null, ["it is missing"]],
    [{ a: { b: 1 } }, { a: [1] }, ["a is missing"]],
    [{ v: [1, 2] }, { v: [1] }, ["v: [1] → [1,2]"]],
    [{ v: [1, 2] }, { v: [1, 3] }, ["v[1]: 3 → 2"]],
    [{ v: "x" }, { v: "x" }, []],
    [{ v: true }, { v: null }, ["v: null → true"]],
    [{ a: 1, b: { c: 2 } }, { b: {} }, []],
  ])("want %j, live %j", async (want, live, found) => {
    expect((await compared(want, live)).differences).toEqual(found);
  });
});

describe("what GitHub leaves out", { tags: ["sanity"] }, () => {
  test.each([
    [{ a: 1, b: { c: 2, d: 3 } }, { b: { d: 4 } }, ["a", "b.c"]],
    [{ a: 1 }, { a: 2 }, []],
    [{ a: 1 }, null, []],
    [{ v: [1] }, { v: [] }, []],
    [{ a: { b: 1 } }, { a: [1] }, []],
    [{ r: [{ a: 1, b: 2 }] }, { r: [{ a: 1 }] }, ["r[0].b"]],
    [{ r: [{ a: 1 }, { a: 2 }] }, { r: [{ a: 1 }] }, []],
    // Rules are matched by their type, in whatever order GitHub lists them.
    [
      { rules: [{ type: "a" }, { type: "b", parameters: { x: 1 } }] },
      { rules: [{ type: "b", parameters: { x: 1 } }, { type: "a" }] },
      [],
    ],
    [
      { rules: [{ type: "a" }, { type: "b", parameters: { x: 1 } }] },
      { rules: [{ type: "b" }, { type: "a" }] },
      ["rules[1].parameters"],
    ],
    [{ rules: [{ type: "a", x: 1 }] }, { rules: [{ type: "c" }] }, []],
  ])("want %j, live %j", async (want, live, found) => {
    expect((await compared(want, live)).skipped).toEqual(found);
  });
});

/** Answers the read of o/r's own settings, and keeps the token each request came with. */
const tokensSeen = (): (string | null)[] => {
  const seen: (string | null)[] = [];
  server.use(
    http.get("https://api.github.com/repos/o/r", ({ request }) => {
      seen.push(request.headers.get("authorization"));
      return HttpResponse.json({ description: "x" });
    }),
  );
  return seen;
};

describe("the token", { tags: ["sanity"] }, () => {
  test("takes GH_TOKEN, then GITHUB_TOKEN", async () => {
    captureConsole();
    fakeGitHub();
    const seen = tokensSeen();
    withEnv({ GH_TOKEN: "a", GITHUB_TOKEN: "b" });
    await main("drift", one());
    withEnv({ GH_TOKEN: undefined });
    await main("drift", one());
    expect(seen).toEqual(["Bearer a", "Bearer b"]);
  });

  test("with neither, asks gh, and says what to do when gh isn't there", async () => {
    withEnv({ GH_TOKEN: undefined, GITHUB_TOKEN: undefined, PATH: tempDir() });
    await expect(main("drift", one())).rejects.toThrow(
      "No GitHub token: set GH_TOKEN, or install gh",
    );
  });

  test("with neither, uses gh's token, asking gh once", async () => {
    captureConsole();
    fakeGitHub();
    const seen = tokensSeen();
    const bin = tempDir({ gh: '#!/bin/sh\necho asked >> "$(dirname "$0")/asked"\necho from-gh\n' });
    // A script needs its execute bit.
    chmodSync(join(bin, "gh"), 0o755);
    withEnv({
      GH_TOKEN: undefined,
      GITHUB_TOKEN: undefined,
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
    });
    await main("drift", one());
    await main("drift", one());
    expect(new Set(seen)).toEqual(new Set(["Bearer from-gh"]));
    expect(readFileSync(join(bin, "asked"), "utf8")).toBe("asked\n");
  });
});

describe("GitHub's answers", { tags: ["sanity"] }, () => {
  test("a write that gets a 404 fails, saying nothing was written", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.missing.add("/repos/o/r");
    // A read reads it as not there yet.
    expect(await main("drift", one())).toBe(1);
    expect(printed.error).toContain("drift: repository: missing on GitHub");
    await expect(main("apply", one())).rejects.toThrow(
      "PATCH /repos/o/r: 404: nothing was written",
    );
  });

  test("a rate limit is a failure, never a setting the token may not touch", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    const later = /^GET \/repos\/o\/r: 403: GitHub's rate limit was reached; try again later$/;
    limited("/repos/o/r", 403, { "x-ratelimit-remaining": "0" });
    await expect(main("drift", one())).rejects.toThrow(later);
    limited("/repos/o/r", 403, {}, "You have exceeded a secondary rate limit.");
    await expect(main("drift", one())).rejects.toThrow(later);
    limited("/repos/o/r", 429, {});
    await expect(main("drift", one())).rejects.toThrow(
      "GET /repos/o/r: 429: GitHub's rate limit was reached; try again later",
    );
    limited("/repos/o/r", 403, { "retry-after": "60" });
    await expect(main("drift", one())).rejects.toThrow(
      "GET /repos/o/r: 403: GitHub's rate limit was reached; try again in 60 s",
    );
    limited("/repos/o/r", 403, { "x-ratelimit-remaining": "4999" }, "Resource not accessible");
    expect(await main("drift", one())).toBe(1);
    expect(printed.log).toContain("skipped repository: the token may not read it");
  });

  test("a 204 reads as nothing there, and a write answered with nothing as written", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    gh.store.set("/repos/o/r", null);
    expect(await main("drift", one())).toBe(1);
    expect(printed.error).toEqual(["drift: repository: it is missing"]);
    // A write that answers 200 with nothing in it reads as none, not as broken JSON.
    server.use(http.patch("https://api.github.com/repos/o/r", () => new HttpResponse("")));
    expect(await main("apply", one())).toBe(0);
    expect(printed.log).toContain("applied repository");
  });

  test("any other failure names the call, and a refused token says so", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    limited("/repos/o/r", 500, {}, "down");
    await expect(main("drift", one())).rejects.toThrow("GET /repos/o/r: 500 down");
    limited("/repos/o/r", 401, {}, "bad");
    await expect(main("drift", one())).rejects.toThrow(
      "GET /repos/o/r: 401: GitHub refused the token",
    );
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("check passes the real file, and fails naming the file for a broken one", async () => {
    const printed = captureConsole();
    expect(await main("check")).toBe(0);
    const bad = join(tempDir({ "s.toml": 'repo = "x"\n' }), "s.toml");
    expect(await main("check", bad)).toBe(1);
    expect(printed.error[0]).toBe(`${bad}: repo must be "owner/name"`);
    expect(await main("drift", bad)).toBe(1);
  });

  test("drift on an empty repo names each section, and apply then leaves none", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    expect(await main("drift")).toBe(1);
    expect(printed.error).toContain("drift: label type:bug: missing on GitHub");
    expect(printed.error).toContain(`drift: ${RENOVATE_HINT}`);

    expect(await main("apply")).toBe(0);
    expect(printed.log).toContain("applied rulesets.main");
    expect(printed.error.at(-1)).toBe(RENOVATE_HINT);
    gh.issues.push("Dependency Dashboard");
    printed.error.length = 0;
    expect(await main("drift")).toBe(0);
    expect(printed.error).toEqual([]);
    expect(printed.log.at(-1)).toBe(`0 difference(s) from ${FILE}`);

    // A second apply updates in place: it creates nothing new.
    const before = gh.calls.length;
    expect(await main("apply")).toBe(0);
    expect(gh.calls.slice(before).filter((c) => c.method === "POST")).toEqual([]);
  });

  test("a setting the token may not read is skipped, not drift; one it may not write fails apply", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Configure Renovate");
    expect(await main("apply")).toBe(0);
    gh.forbidden.add("/repos/markurtz/markurtz/actions/permissions/workflow");
    printed.log.length = 0;
    expect(await main("apply")).toBe(1);
    expect(printed.log).toContain("skipped actions.workflow: the token may not write it");
    expect(printed.log).not.toContain("applied actions.workflow");
    expect(printed.error.at(-1)).toMatch(
      /^settings: 1 of \d+ settings were not applied: the token may not write them$/,
    );
    expect(await main("drift")).toBe(0);
    expect(printed.log).toContain("skipped actions.workflow: the token may not read it");
  });

  test("apply to a repository GitHub does not show this token fails, and says applied of nothing", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub().missing.add("/repos/markurtz/markurtz");
    await expect(main("apply")).rejects.toThrow(
      "PATCH /repos/markurtz/markurtz: 404: nothing was written",
    );
    expect(printed.log.filter((line) => line.startsWith("applied"))).toEqual([]);
    expect(await cli("apply")).toBe(1);
  });

  test("a rate limit while comparing stops the run, rather than passing with settings uncompared", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    server.use(
      http.get(
        "https://api.github.com/repos/markurtz/markurtz/actions/permissions/workflow",
        () => new HttpResponse("", { status: 403, headers: { "x-ratelimit-remaining": "0" } }),
      ),
    );
    await expect(main("drift")).rejects.toThrow(/permissions\/workflow: 403: GitHub's rate limit/);
  });

  test("a label, ruleset or environment only GitHub has is drift, and apply leaves it there", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    expect(await main("drift")).toBe(0);
    const repo = "/repos/markurtz/markurtz";
    gh.store.set(`${repo}/labels/Wontfix`, { name: "Wontfix" });
    // A file's label in other letters is the same label to GitHub.
    gh.store.set(`${repo}/labels/DEPS`, gh.store.get(`${repo}/labels/deps`));
    gh.store.delete(`${repo}/labels/deps`);
    gh.store.set(`${repo}/rulesets/99`, { id: 99, name: "by-hand" });
    gh.store.set(`${repo}/environments/staging`, { protection_rules: [] });
    expect(await main("drift")).toBe(1);
    const why = `on GitHub but not in ${FILE}: add it to the file, or remove it on GitHub`;
    expect(printed.error.filter((line) => line.includes("on GitHub but not"))).toEqual([
      `drift: label Wontfix: ${why}`,
      `drift: ruleset by-hand: ${why}`,
      `drift: environment staging: ${why}`,
    ]);
    expect(await main("apply")).toBe(0);
    expect(gh.store.has(`${repo}/labels/Wontfix`)).toBe(true);
    expect(gh.store.has(`${repo}/rulesets/99`)).toBe(true);
  });

  test("more labels than one page holds are all read", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    server.use(
      http.get("https://api.github.com/repos/markurtz/markurtz/labels", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        return HttpResponse.json(
          page === 1
            ? Array.from({ length: 100 }, () => ({ name: "deps" }))
            : page === 2
              ? [{ name: "late" }]
              : [],
        );
      }),
    );
    expect(await main("drift")).toBe(1);
    expect(printed.error.join("\n")).toContain("drift: label late: on GitHub but not");
  });

  test("a security setting the token cannot see is skipped, not read as off", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    gh.missing.add("/repos/markurtz/markurtz/private-vulnerability-reporting");
    expect(await main("drift")).toBe(0);
    expect(printed.log).toContain(
      "skipped security.private_vulnerability_reporting: the token may not read it",
    );
    expect(printed.error.join("\n")).not.toContain("private_vulnerability_reporting");
  });

  test.each([
    ["vulnerability_alerts", "vulnerability-alerts"],
    ["immutable_releases", "immutable-releases"],
  ])(
    "%s switched off on GitHub answers 404, which is drift from the file's true",
    async (key, path) => {
      const printed = captureConsole();
      withEnv({ GH_TOKEN: "t" });
      const gh = fakeGitHub();
      gh.issues.push("Dependency Dashboard");
      expect(await main("apply")).toBe(0);
      expect(await main("drift")).toBe(0);
      gh.store.delete(`/repos/markurtz/markurtz/${path}`);
      expect(await main("drift")).toBe(1);
      expect(printed.error).toContain(`drift: security.${key}: false → true`);
      expect(printed.log.join("\n")).not.toContain(`skipped security.${key}`);
    },
  );

  test("automated_security_fixes off answers 404, which matches the file's false", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    expect(gh.store.has("/repos/markurtz/markurtz/automated-security-fixes")).toBe(false);
    expect(await main("drift")).toBe(0);
    expect(printed.log.join("\n")).not.toContain("skipped security.automated_security_fixes");
    // Switched on by hand, it is drift.
    gh.store.set("/repos/markurtz/markurtz/automated-security-fixes", { enabled: true });
    expect(await main("drift")).toBe(1);
    expect(printed.error).toContain("drift: security.automated_security_fixes: true → false");
  });

  test("every branch and no branch are told apart, and so are protected branches", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    const env = "/repos/markurtz/markurtz/environments";
    // infra-plan names no branches: every branch may deploy. Its policy set to custom with no
    // branch named lets none.
    gh.store.set(`${env}/infra-plan`, {
      protection_rules: [],
      deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
    });
    expect(await main("drift")).toBe(1);
    expect(printed.error).toContain("drift: environments.infra-plan: branches: [] → null");
    printed.error.length = 0;
    gh.store.set(`${env}/infra-plan`, {
      protection_rules: [],
      deployment_branch_policy: { protected_branches: true, custom_branch_policies: false },
    });
    expect(await main("drift")).toBe(1);
    expect(printed.error).toContain(
      'drift: environments.infra-plan: branches: "protected branches" → null',
    );
  });

  test("a file with only a repo and one section reads and applies, with nothing else touched", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    const file = join(
      tempDir({
        "s.toml": 'repo = "o/r"\n[rulesets.tags]\ntarget = "tag"\ninclude = ["v*"]\n',
      }),
      "s.toml",
    );
    expect(await main("check", file)).toBe(0);
    expect(await main("apply", file)).toBe(0);
    expect(printed.log).toEqual(["applied rulesets.tags"]);
    expect(gh.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`)).toEqual([
      "POST /repos/o/r/rulesets",
    ]);
    expect(await main("drift", file)).toBe(0);
  });

  test("only Renovate's own issues count as Renovate being there", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    const asked: (string | null)[] = [];
    server.use(
      http.get("https://api.github.com/repos/o/r/issues", ({ request }) => {
        asked.push(new URL(request.url).searchParams.get("creator"));
        return HttpResponse.json([]);
      }),
    );
    const printed = captureConsole();
    expect(await main("drift", one())).toBe(1);
    expect(asked).toEqual(["renovate[bot]"]);
    expect(printed.error).toContain(`drift: ${RENOVATE_HINT}`);
    printed.error.length = 0;
    await main("drift");
    expect(printed.error).not.toContain(`drift: ${RENOVATE_HINT}`);
  });

  test("any other failure on one setting stops the run", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    server.use(
      http.get(
        "https://api.github.com/repos/markurtz/markurtz/actions/permissions/workflow",
        () => new HttpResponse("down", { status: 500 }),
      ),
    );
    await expect(main("drift")).rejects.toThrow(/permissions\/workflow.*500 down/);
  });

  test("a failure reading the Renovate issues, other than a refusal, stops the run", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    server.use(
      http.get(
        "https://api.github.com/repos/markurtz/markurtz/issues",
        () => new HttpResponse("down", { status: 500 }),
      ),
    );
    await expect(main("drift")).rejects.toThrow(/issues.*500 down/);
  });

  test("an environment's reviewers are looked up and compared by login", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    const file = fileWith("reviewers = []", 'reviewers = ["markurtz"]');
    expect(await main("apply", file)).toBe(0);
    expect(await main("drift", file)).toBe(0);
    expect(gh.calls).toContainEqual({ method: "GET", path: "/users/markurtz" });
  });

  test("a self-review rule that was applied with its reviewer is no drift", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub().issues.push("Dependency Dashboard");
    expect(await main("apply", reviewed())).toBe(0);
    expect(await main("drift", reviewed())).toBe(0);
    expect(await main("drift")).toBe(1);
  });

  test("a reviewer GitHub doesn't know stops the run, naming them", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub().issues.push("Dependency Dashboard");
    const file = fileWith("reviewers = []", 'reviewers = ["no such/one"]');
    await expect(main("apply", file)).rejects.toThrow(
      "environments.release: reviewer no such/one is no GitHub user",
    );
  });

  test("an environment's prevent_self_review is compared too", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub().issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    expect(await main("drift", reviewed())).toBe(1);
    expect(printed.error.join("\n")).toMatch(
      /drift: environments\.release: [^\n]*prevent_self_review/,
    );
  });
});

describe("drift fixes", { tags: ["regression"] }, () => {
  test("fields GitHub leaves out for this token are skipped, not drift", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    server.use(
      http.get("https://api.github.com/repos/markurtz/markurtz", () =>
        HttpResponse.json({ name: "markurtz" }),
      ),
    );
    expect(await main("drift")).toBe(0);
    expect(printed.log.join("\n")).toMatch(
      /skipped repository: [^\n]*allow_squash_merge[^\n]*: the token may not read them/,
    );
  });

  test("a token that may touch no setting fails, for drift and apply alike", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    server.use(http.all("https://api.github.com/*", () => new HttpResponse("", { status: 403 })));
    expect(await main("drift")).toBe(1);
    expect(printed.error).toContain(
      "settings: the token may not read any setting, so nothing was compared",
    );
    expect(await main("apply")).toBe(1);
    expect(printed.error.at(-1)).toBe(
      "settings: the token may not write any setting, so nothing was applied",
    );
  });

  test("a token that may not list rulesets or read issues is skipped, and the check passes", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    expect(await main("apply")).toBe(0);
    gh.forbidden.add("/repos/markurtz/markurtz/rulesets");
    gh.forbidden.add("/repos/markurtz/markurtz/issues");
    expect(await main("drift")).toBe(0);
    expect(printed.log).toContain("skipped rulesets.main: the token may not read it");
    expect(printed.log).toContain("skipped the Renovate check: the token may not read issues");
  });

  test("a listing that fails for any other reason stops the check, naming the call", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    expect(await main("apply")).toBe(0);
    server.use(
      http.get(
        "https://api.github.com/repos/markurtz/markurtz/labels",
        () => new HttpResponse("down", { status: 500 }),
      ),
    );
    await expect(main("drift")).rejects.toThrow(
      /^GET \/repos\/markurtz\/markurtz\/labels\S*: 500 down$/,
    );
  });

  test("a branch taken out of an environment loses its deployment policy", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    const narrower = fileWith('branches = ["main", "release/*"]', 'branches = ["main"]');
    expect(await main("apply", narrower)).toBe(0);
    expect(
      gh.calls
        .filter((c) => c.method === "DELETE" && c.path.includes("/environments/"))
        .map((c) => c.path),
    ).toEqual([
      expect.stringMatching(
        /\/environments\/cloudflare-production\/deployment-branch-policies\/\d+$/,
      ),
    ]);
    expect(await main("drift", narrower)).toBe(0);
  });
});

describe("cli", { tags: ["sanity"] }, () => {
  test("prints the usage for an unknown mode", async () => {
    const printed = captureConsole();
    expect(await cli("")).toBe(2);
    expect(printed.error[0]).toMatch(/^usage: /);
  });

  test("runs a mode, and turns an error into a message and exit 1", async () => {
    const printed = captureConsole();
    expect(await cli("check")).toBe(0);
    withEnv({ GH_TOKEN: "t" });
    server.use(
      http.all("https://api.github.com/*", () => new HttpResponse("down", { status: 500 })),
    );
    expect(await cli("drift")).toBe(1);
    expect(printed.error.at(-1)).toMatch(/^settings: GET \/repos\/markurtz\/markurtz.*: 500 down$/);
  });
});
