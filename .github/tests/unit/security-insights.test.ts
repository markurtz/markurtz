// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// .github/security-insights.yml is a public statement of which scanners run. Every tool it lists
// must appear in a workflow, an action or a mise task, so a removed scanner can't stay claimed;
// and every tool a project's scan task runs is listed, so an added scanner is stated too.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse as parseToml } from "smol-toml";
import { parse } from "yaml";
import { allSteps } from "../helpers/workflows";

const INSIGHTS = ".github/security-insights.yml";
const TASKS = ".mise/tasks";

/** The tool names under `repository.security.tools`. */
const toolsOf = (text: string): string[] =>
  (
    (parse(text) as { repository?: { security?: { tools?: { name: string }[] } } })?.repository
      ?.security?.tools ?? []
  ).map((t) => t.name);

/** A file's text without its comments (# for YAML and shell, // for scripts). */
const code = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !/^\s*(#|\/\/|\*)/.test(line))
    .join("\n");

/** Every file under a folder, recursively. */
const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)],
  );

/** The repo's tracked files that match a pattern. */
const tracked = (pattern: RegExp): string[] =>
  execFileSync("git", ["ls-files"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => pattern.test(file));

/** Whether a tool is named as a word of some text that runs, whatever its case. */
const runs = (tool: string, sources: readonly string[]): boolean => {
  const word = new RegExp(
    String.raw`(^|[^\w-])${tool.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)}($|[^\w-])`,
    "im",
  );
  return sources.some((text) => word.test(text));
};

describe("security-insights.yml names only tools that run", { tags: ["smoke"] }, () => {
  test("each listed tool is a word of something a workflow, an action or a task runs", () => {
    // What a step runs or uses, not what it is called: a step's name claims nothing. An
    // action is named for its tool, as codeql-action is.
    const sources = [
      ...allSteps().map((s) => `${(s.uses ?? "").replace("-action/", "/")}\n${code(s.run ?? "")}`),
      ...filesUnder(TASKS).map((f) => code(readFileSync(f, "utf8"))),
      // Each project's own tasks, infra's among them.
      ...tracked(/^[\w/-]+\/\.mise\/tasks\//).map((f) => code(readFileSync(f, "utf8"))),
    ];
    const tools = toolsOf(readFileSync(INSIGHTS, "utf8"));
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.filter((name) => !runs(name, sources))).toEqual([]);
  });

  test("a name inside another word is not the tool", () => {
    expect(runs("osv", ["run osv-scanner --lockfile x"])).toBe(false);
    expect(runs("osv-scanner", ["run osv-scanner --lockfile x"])).toBe(true);
    expect(runs("CodeQL", ["github/codeql-action/analyze@abc"])).toBe(false);
    expect(runs("CodeQL", ["github/codeql/analyze@abc"])).toBe(true);
    expect(runs("mise audit", ["mise audit --json"])).toBe(true);
  });
});

/** The tools mise installs for any project: the names in each config's [tools], without a backend. */
const installed = (): string[] => [
  ...new Set(
    tracked(/(^|\/)\.mise\/(config|conf\.d\/[\w-]+)\.toml$/).flatMap((file) =>
      Object.keys(
        (parseToml(readFileSync(file, "utf8")) as { tools?: Record<string, unknown> }).tools ?? {},
      ).map((name) => name.split(":").pop() ?? name),
    ),
  ),
];

/**
 * The installed tools a scan task runs, as a word of its code, and `mise audit` where it runs
 * that. The tools that only carry a scan (the runtimes and git) are no scanners.
 */
const CARRIERS = new Set(["node", "pnpm", "jq", "gh"]);
const scannersIn = (text: string, tools: readonly string[]): string[] => [
  ...tools.filter(
    (tool) =>
      !CARRIERS.has(tool) && new RegExp(String.raw`(^|[\s("'=])${tool}(\s|$)`, "m").test(text),
  ),
  ...(/\bmise audit\b/.test(text) ? ["mise audit"] : []),
];

describe("security-insights.yml names every scanner that runs", { tags: ["smoke"] }, () => {
  test("each tool a scan task runs is listed, the infra scan's too", () => {
    const listed = new Set(toolsOf(readFileSync(INSIGHTS, "utf8")).map((n) => n.toLowerCase()));
    const tools = installed();
    const tasks = tracked(/(^|\/)\.mise\/(tasks\/([\w-]+\/)?scan(\.ts)?|lib\/[\w/-]*scan\.sh)$/);
    expect(tasks).toContain("infra/.mise/tasks/scan");
    const run = tasks.flatMap((task) =>
      scannersIn(code(readFileSync(task, "utf8")), tools).map((tool) => ({ task, tool })),
    );
    expect(run.map((r) => r.tool)).toEqual(expect.arrayContaining(["gitleaks", "trivy"]));
    expect(run.filter((r) => !listed.has(r.tool)).map((r) => `${r.task}: ${r.tool}`)).toEqual([]);
  });

  test("a scanner is a tool the task runs, not one it names in passing", () => {
    const tools = ["trivy", "node", "zizmor"];
    expect(scannersIn("trivy=(trivy config)\nnode x.mjs\n", tools)).toEqual(["trivy"]);
    expect(scannersIn("run zizmor --offline .\nmise audit --json\n", tools)).toEqual([
      "zizmor",
      "mise audit",
    ]);
    expect(scannersIn("echo no-trivy-here\n", tools)).toEqual([]);
  });
});

describe("toolsOf", { tags: ["sanity"] }, () => {
  test("reads the tool names, and nothing else named", () => {
    const text =
      'project:\n  name: "x"\nrepository:\n  security:\n    tools:\n      - name: "gitleaks"\n      - name: zizmor\n';
    expect(toolsOf(text)).toEqual(["gitleaks", "zizmor"]);
    expect(toolsOf("project: {}\n")).toEqual([]);
  });
});
