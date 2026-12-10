// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// Repository settings as code (generators map 7 to 9): `check` reads the file's shape offline,
// `drift` names each difference from GitHub, and `apply` writes the file, safe to rerun. GitHub
// is a fake on MSW (test pass N-028).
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
  main,
  RENOVATE_HINT,
  rulesetBody,
  type Settings,
  token,
} from "../../../../../.config/mise/tasks/repo/lib/settings";
import { captureConsole } from "../../../../support/console";
import { withEnv } from "../../../../support/env";
import { repoFile, tempDir } from "../../../../support/fs";
import { fakeGitHub } from "../../../../support/github";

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
    s.environments = { prod: { wait: 1 } as never };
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
    expect(JSON.stringify(body["rules"])).toContain('"context":"ci-ok","integration_id":15368');
    expect(JSON.stringify(body["rules"])).toContain('"require_code_owner_review":true');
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
  test.each([
    [{ a: 1 }, { a: 1, b: 2 }, []],
    [{ a: { b: 1 } }, { a: { b: 2 } }, ["a.b: 2 → 1"]],
    [{ a: 1 }, null, ["it is missing"]],
    [{ a: { b: 1 } }, { a: [1] }, ["a is missing"]],
    [[1, 2], [1], ["[1] → [1,2]"]],
    [[1, 2], [1, 3], ["[1]: 3 → 2"]],
    ["x", "x", []],
    [true, undefined, ["undefined → true"]],
  ])("want %j, live %j", (want, live, found) => {
    expect(differences(want, live as never)).toEqual(found);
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

  test("with neither, uses gh's token", () => {
    const bin = tempDir({ gh: "#!/bin/sh\necho from-gh\n" });
    // A script needs its execute bit.
    require("node:fs").chmodSync(join(bin, "gh"), 0o755);
    withEnv({
      GH_TOKEN: undefined,
      GITHUB_TOKEN: undefined,
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
    });
    expect(token()).toBe("from-gh");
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
    const { server } = await import("../../../../support/setup");
    const { http, HttpResponse } = await import("msw");
    server.use(
      http.get("https://api.github.com/boom", () => new HttpResponse("down", { status: 500 })),
    );
    await expect(api("GET", "/boom")).rejects.toThrow("GET /boom: 500 down");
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
    const { server } = await import("../../../../support/setup");
    const { http, HttpResponse } = await import("msw");
    server.use(
      http.get(
        "https://api.github.com/repos/markurtz/markurtz/pages",
        () => new HttpResponse("down", { status: 500 }),
      ),
    );
    await expect(main("drift")).rejects.toThrow(/pages.*500 down/);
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
    const { server } = await import("../../../../support/setup");
    const { http, HttpResponse } = await import("msw");
    server.use(
      http.all("https://api.github.com/*", () => new HttpResponse("down", { status: 500 })),
    );
    expect(await cli("drift")).toBe(1);
    expect(printed.error.at(-1)).toMatch(/^settings: GET \/repos\/markurtz\/markurtz.*: 500 down$/);
  });
});
