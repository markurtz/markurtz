// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Repository settings as code: `check` reads the file's shape offline,
// `drift` names each difference from GitHub, and `apply` writes the file, safe to rerun. GitHub
// is a fake on MSW.
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "smol-toml";
import { describe, expect, test } from "vitest";
import {
  api,
  check,
  cli,
  differences,
  FILE,
  Forbidden,
  hidden,
  main,
  RENOVATE_HINT,
  rulesetBody,
  type Settings,
  token,
} from "../../../../tasks/repo/lib/settings";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { repoFile, tempDir } from "@markurtz/testing/fs";
import { fakeGitHub } from "../../../../../.github/tests/helpers/github";

const settings = (): Settings => parse(repoFile(FILE)) as unknown as Settings;

describe("check", { tags: ["smoke"] }, () => {
  test("accepts the real settings.toml", () => {
    expect(check(settings())).toEqual([]);
  });

  test("names each shape error", () => {
    const s = settings() as unknown as Record<string, unknown> & Settings;
    s["extra"] = {};
    s.repo = "nope";
    s.security = { vulnerability_alerts: "yes" as unknown as boolean };
    s.pages = { build_type: "branch" as "workflow", cname: "Not A Domain" };
    s.environments = {
      prod: { wait: 1 } as never,
      dev: { branches: "main", reviewers: [1], prevent_self_review: "yes" } as never,
    };
    s.rulesets = {
      bad: {
        target: "commit" as "tag",
        include: [],
        bypass: ["anyone" as "admin"],
        rules: ["merge"],
      },
      bare: { target: "tag", include: ["v*"], bypass: [], rules: [] } as never,
    };
    s.repository = { topics: ["Has Caps"] };
    s.labels = [
      { name: "a", color: "FFF", description: "x" },
      { name: "a", color: "ffffff" } as never,
    ];
    expect(check(s)).toEqual([
      "unknown section [extra]",
      'repo must be "owner/name"',
      "security.vulnerability_alerts must be true or false",
      "pages.build_type must be workflow or legacy",
      'pages.cname must be a domain name, such as "example.com"',
      "environments.prod.wait is unknown",
      "environments.dev.branches must be a list of branch names",
      "environments.dev.reviewers must be a list of logins",
      "environments.dev.prevent_self_review must be true or false",
      "rulesets.bad.target must be branch or tag",
      "rulesets.bad.include must list refs",
      'rulesets.bad: unknown rule "merge"',
      'rulesets.bad: bypass may only be "admin"',
      "repository.topics must be lowercase words joined by hyphens",
      'label "a": color must be six lowercase hex digits',
      'label "a" appears twice',
      'label "a" needs a description',
    ]);
  });

  test("an empty file has only the missing repo and pages to name", () => {
    expect(check({} as Settings)).toEqual([
      'repo must be "owner/name"',
      "pages.build_type must be workflow or legacy",
    ]);
  });
});

describe("rulesetBody", { tags: ["sanity"] }, () => {
  test("adds the required checks and pull-request rule, and lets admins bypass by PR", () => {
    const body = rulesetBody("main", settings().rulesets["main"] as Settings["rulesets"][string]);
    expect(body["bypass_actors"]).toEqual([
      { actor_id: 5, actor_type: "RepositoryRole", bypass_mode: "pull_request" },
    ]);
    expect(JSON.stringify(body["rules"])).toContain('"context":"CI result","integration_id":15368');
    expect(JSON.stringify(body["rules"])).toContain('"require_code_owner_review":false');
  });

  test("a tag ruleset's admins always bypass, with no checks or exclusions", () => {
    const body = rulesetBody("tags", {
      target: "tag",
      include: ["v*"],
      bypass: ["admin"],
      rules: ["update"],
    });
    expect(body["rules"]).toEqual([{ type: "update" }]);
    expect(body["conditions"]).toEqual({ ref_name: { include: ["v*"], exclude: [] } });
    expect((body["bypass_actors"] as { bypass_mode: string }[])[0]?.bypass_mode).toBe("always");
  });
});

describe("differences", { tags: ["sanity"] }, () => {
  test("lists compare without order, and a missing entry is still a difference", () => {
    expect(
      differences([{ context: "a" }, { context: "b" }], [{ context: "b" }, { context: "a" }]),
    ).toEqual([]);
    expect(differences(["a", "b"], ["b", "c"])).toEqual(['[0]: "b" → "a"', '[1]: "c" → "b"']);
  });

  test.each([
    [{ a: 1 }, { a: 1, b: 2 }, []],
    [{ a: { b: 1 } }, { a: { b: 2 } }, ["a.b: 2 → 1"]],
    [{ a: 1 }, null, ["it is missing"]],
    [{ a: { b: 1 } }, { a: [1] }, ["a is missing"]],
    [[1, 2], [1], ["[1] → [1,2]"]],
    [[1, 2], [1, 3], ["[1]: 3 → 2"]],
    ["x", "x", []],
    [true, undefined, ["undefined → true"]],
    [{ a: 1, b: { c: 2 } }, { b: {} }, []],
  ])("want %j, live %j", (want, live, found) => {
    expect(differences(want, live as never)).toEqual(found);
  });
});

describe("hidden", { tags: ["sanity"] }, () => {
  test.each([
    [{ a: 1, b: { c: 2, d: 3 } }, { b: { d: 4 } }, ["a", "b.c"]],
    [{ a: 1 }, { a: 2 }, []],
    [{ a: 1 }, null, []],
    [[1], [], []],
    [{ a: { b: 1 } }, { a: [1] }, []],
    [{ r: [{ a: 1, b: 2 }] }, { r: [{ a: 1 }] }, ["r[0].b"]],
    [{ r: [{ a: 1 }, { a: 2 }] }, { r: [{ a: 1 }] }, []],
  ])("want %j, live %j", (want, live, found) => {
    expect(hidden(want, live as never)).toEqual(found);
  });
});

describe("token", { tags: ["sanity"] }, () => {
  test("takes GH_TOKEN, then GITHUB_TOKEN", () => {
    withEnv({ GH_TOKEN: "a", GITHUB_TOKEN: "b" });
    expect(token()).toBe("a");
    withEnv({ GH_TOKEN: undefined });
    expect(token()).toBe("b");
  });

  test("with neither, asks gh, and says what to do when gh isn't there", () => {
    withEnv({ GH_TOKEN: undefined, GITHUB_TOKEN: undefined, PATH: tempDir() });
    expect(() => token()).toThrow("No GitHub token: set GH_TOKEN, or install gh");
  });

  test("with neither, uses gh's token, asking gh once", () => {
    const bin = tempDir({ gh: '#!/bin/sh\necho asked >> "$(dirname "$0")/asked"\necho from-gh\n' });
    // A script needs its execute bit.
    chmodSync(join(bin, "gh"), 0o755);
    withEnv({
      GH_TOKEN: undefined,
      GITHUB_TOKEN: undefined,
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
    });
    expect(token()).toBe("from-gh");
    expect(token()).toBe("from-gh");
    expect(readFileSync(join(bin, "asked"), "utf8")).toBe("asked\n");
  });
});

describe("api", { tags: ["sanity"] }, () => {
  test("is undefined for a 404, null for a 204, and the JSON otherwise", async () => {
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.store.set("/repos/o/r/a", { x: 1 });
    gh.store.set("/repos/o/r/b", null);
    expect(await api("GET", "/repos/o/r/none")).toBeUndefined();
    expect(await api("GET", "/repos/o/r/b")).toBeNull();
    expect(await api("GET", "/repos/o/r/a")).toEqual({ x: 1 });
  });

  test("throws Forbidden for a 403, and an error naming the call for any other failure", async () => {
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.forbidden.add("/repos/o/r/secret");
    await expect(api("GET", "/repos/o/r/secret")).rejects.toBeInstanceOf(Forbidden);
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
    server.use(
      http.get("https://api.github.com/boom", () => new HttpResponse("down", { status: 500 })),
    );
    await expect(api("GET", "/boom")).rejects.toThrow("GET /boom: 500 down");
    server.use(
      http.get("https://api.github.com/old", () => new HttpResponse("bad", { status: 401 })),
    );
    await expect(api("GET", "/old")).rejects.toThrow("GET /old: 401: GitHub refused the token");
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("check passes the real file, and fails naming the file for a broken one", async () => {
    const printed = captureConsole();
    expect(await main("check")).toBe(0);
    const bad = join(
      tempDir({ "s.toml": 'repo = "x"\n[pages]\nbuild_type = "workflow"\n' }),
      "s.toml",
    );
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

  test("a setting the token may not read or write is skipped, not drift", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Configure Renovate");
    gh.forbidden.add("/repos/markurtz/markurtz/pages");
    await main("apply");
    expect(printed.log).toContain("skipped pages: the token may not write it");
    await main("drift");
    expect(printed.log).toContain("skipped pages: the token may not read it");
  });

  test("any other failure on one setting stops the run", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
    server.use(
      http.get(
        "https://api.github.com/repos/markurtz/markurtz/pages",
        () => new HttpResponse("down", { status: 500 }),
      ),
    );
    await expect(main("drift")).rejects.toThrow(/pages.*500 down/);
  });

  test("a failure reading the Renovate issues, other than a refusal, stops the run", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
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
    const file = join(
      tempDir({
        "s.toml": repoFile(FILE).replace("reviewers = []", 'reviewers = ["markurtz"]'),
      }),
      "s.toml",
    );
    expect(await main("apply", file)).toBe(0);
    expect(await main("drift", file)).toBe(0);
    expect(gh.calls).toContainEqual({ method: "GET", path: "/users/markurtz" });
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
    const stricter = fileWith("prevent_self_review = false", "prevent_self_review = true");
    expect(await main("drift", stricter)).toBe(1);
    expect(printed.error.join("\n")).toMatch(
      /drift: environments\.release: [^\n]*prevent_self_review/,
    );
  });
});

/** The real file with one line changed, in a temp folder. */
const fileWith = (from: string, to: string): string =>
  join(tempDir({ "s.toml": repoFile(FILE).replace(from, to) }), "s.toml");

describe("drift fixes", { tags: ["regression"] }, () => {
  test("fields GitHub leaves out for this token are skipped, not drift", async () => {
    const printed = captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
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
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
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
      expect.stringMatching(/\/environments\/github-pages\/deployment-branch-policies\/\d+$/),
    ]);
    expect(await main("drift", narrower)).toBe(0);
  });

  test("a new Pages site gets its domain and HTTPS setting", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.issues.push("Dependency Dashboard");
    expect(await main("apply")).toBe(0);
    expect(gh.store.get("/repos/markurtz/markurtz/pages")).toEqual({
      build_type: "workflow",
      cname: "markurtz.com",
      https_enforced: true,
    });
    expect(await main("drift")).toBe(0);
  });

  test("the file asks for no code-owner review, commit messages in squashes, and HTTPS", () => {
    const s = settings();
    expect(s.repository["squash_merge_commit_message"]).toBe("PR_BODY");
    expect(s.pages.https_enforced).toBe(true);
    for (const r of Object.values(s.rulesets).filter((x) => x.pull_request))
      expect(r.pull_request?.["require_code_owner_review"]).toBe(false);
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
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
    server.use(
      http.all("https://api.github.com/*", () => new HttpResponse("down", { status: 500 })),
    );
    expect(await cli("drift")).toBe(1);
    expect(printed.error.at(-1)).toMatch(/^settings: GET \/repos\/markurtz\/markurtz.*: 500 down$/);
  });
});
