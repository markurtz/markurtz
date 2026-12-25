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
  RENOVATE_BOT,
  RENOVATE_HINT,
  renovateActive,
  rulesetBody,
  type Ruleset,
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
    s.environments = {
      prod: { wait: 1 } as never,
      dev: { branches: "main", reviewers: [1], prevent_self_review: "yes" } as never,
      none: { branches: [] },
    };
    s.rulesets = {
      bad: {
        target: "commit" as "tag",
        include: [],
        bypass: ["anyone" as "admin"],
        rules: ["merge"],
      },
      bare: { target: "tag", include: ["v*"] },
      loose: {
        target: "tag",
        include: ["v*"],
        exclude: "v0" as never,
        rules: "update" as never,
        bypass: "admin" as never,
        required_status_checks: [1] as never,
        strict: "no" as never,
        pull_request: ["review"] as never,
      },
    };
    s.repository = {
      topics: ["Has Caps"],
      security_and_analysis: { secret_scanning: "on" as never },
    };
    s.actions = { selected: "all" as never, retention: { days: "14" as never } };
    s.labels = [
      { name: "a", color: "FFF", description: "x" },
      { name: "A", color: "ffffff" } as never,
      { color: "ffffff", description: "x" } as never,
    ];
    expect(check(s)).toEqual([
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

  test("a topic that is not text is refused, though it would read as a word", () => {
    const s = settings();
    s.repository = { topics: [2026 as never] };
    expect(check(s)).toEqual(["repository.topics must be lowercase words joined by hyphens"]);
  });

  test("a section of the wrong kind is named, and nothing inside it is read", () => {
    const s = {
      repo: "o/r",
      repository: "mine",
      security: [true],
      actions: 1,
      environments: [],
      rulesets: "none",
      labels: { name: "a" },
    } as unknown as Settings;
    expect(check(s)).toEqual([
      "[repository] must be a table",
      "[security] must be a table",
      "[actions] must be a table",
      "[environments] must be a table",
      "[rulesets] must be a table",
      "labels must be a list of [[labels]] tables",
    ]);
    expect(
      check({
        repo: "o/r",
        environments: { dev: 1 },
        rulesets: { main: [] },
      } as unknown as Settings),
    ).toEqual(["[environments.dev] must be a table", "[rulesets.main] must be a table"]);
  });

  test("an empty file has only the missing repo to name", () => {
    expect(check({} as Settings)).toEqual(['repo must be "owner/name"']);
  });
});

describe("rulesetBody", { tags: ["sanity"] }, () => {
  test("adds the required checks and pull-request rule, and lets admins bypass by PR", () => {
    const body = rulesetBody("main", settings().rulesets?.["main"] as Ruleset);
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

  test("a ruleset with no rules or bypass list has none, rather than stopping the run", () => {
    const body = rulesetBody("bare", { target: "tag", include: ["v*"] });
    expect(body["rules"]).toEqual([]);
    expect(body["bypass_actors"]).toEqual([]);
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
  test("a write that gets a 404 fails, saying nothing was written", async () => {
    withEnv({ GH_TOKEN: "t" });
    const gh = fakeGitHub();
    gh.missing.add("/repos/o/gone");
    expect(await api("GET", "/repos/o/gone/labels/a")).toBeUndefined();
    await Promise.all(
      ["PUT", "PATCH", "POST", "DELETE"].map((method) =>
        expect(api(method, "/repos/o/gone/labels", {})).rejects.toThrow(
          `${method} /repos/o/gone/labels: 404: nothing was written`,
        ),
      ),
    );
  });

  test("a rate limit is a failure, never a setting the token may not touch", async () => {
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
    const limited = (path: string, status: number, headers: Record<string, string>, text = "") =>
      server.use(
        http.get(
          `https://api.github.com${path}`,
          () => new HttpResponse(text, { status, headers }),
        ),
      );
    limited("/primary", 403, { "x-ratelimit-remaining": "0" });
    limited("/secondary", 403, { "retry-after": "60" });
    limited("/worded", 403, {}, "You have exceeded a secondary rate limit.");
    limited("/too-many", 429, {});
    limited("/refused", 403, { "x-ratelimit-remaining": "4999" }, "Resource not accessible");
    const failures = await Promise.all(
      ["/primary", "/worded", "/too-many"].map((path) =>
        api("GET", path).catch((error: unknown) => error),
      ),
    );
    for (const failed of failures) {
      expect(failed).not.toBeInstanceOf(Forbidden);
      expect((failed as Error).message).toMatch(
        /^GET \/[a-z-]+: 4\d\d: GitHub's rate limit was reached; try again later$/,
      );
    }
    await expect(api("GET", "/secondary")).rejects.toThrow(
      "GET /secondary: 403: GitHub's rate limit was reached; try again in 60 s",
    );
    await expect(api("GET", "/refused")).rejects.toBeInstanceOf(Forbidden);
  });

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
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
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
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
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
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
    const asked: (string | null)[] = [];
    server.use(
      http.get("https://api.github.com/repos/o/r/issues", ({ request }) => {
        asked.push(new URL(request.url).searchParams.get("creator"));
        return HttpResponse.json([]);
      }),
    );
    expect(await renovateActive("o/r")).toBe(false);
    expect(asked).toEqual([RENOVATE_BOT]);
    expect(await renovateActive("markurtz/markurtz")).toBe(true);
  });

  test("any other failure on one setting stops the run", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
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

  test("a listing that fails for any other reason stops the check, naming the call", async () => {
    captureConsole();
    withEnv({ GH_TOKEN: "t" });
    fakeGitHub();
    expect(await main("apply")).toBe(0);
    const { server } = await import("@markurtz/testing/setup-node");
    const { http, HttpResponse } = await import("msw");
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

  test("the file asks for no code-owner review, and commit messages in squashes", () => {
    const s = settings();
    expect(s.repository?.["squash_merge_commit_message"]).toBe("PR_BODY");
    for (const r of Object.values(s.rulesets ?? {}).filter((x) => x.pull_request))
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
