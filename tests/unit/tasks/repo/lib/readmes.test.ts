// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// The folder READMEs' file tables (generators map 5): rows follow the files, generated cells are
// rewritten every time, hand-written cells are kept, and a new row is seeded from the file.
import { describe, expect, test } from "vitest";
import {
  cells,
  headerSentence,
  main,
  owners,
  readers,
  render,
  strip,
  TODO,
  triggers,
} from "../../../../../.config/mise/tasks/repo/lib/readmes";
import { captureConsole } from "../../../../helpers/console";
import { readIn, tempRepo } from "../../../../helpers/fs";

const SPDX = "# SPDX-License-Identifier: Apache-2.0\n# SPDX-FileCopyrightText: x\n";

describe("headerSentence", { tags: ["sanity"] }, () => {
  test.each([
    ["the first sentence", `${SPDX}#\n# Builds the site. Then more.\n`, "Builds the site"],
    ["up to a colon", `${SPDX}# Runs these: a, b\n`, "Runs these"],
    ["across lines", `${SPDX}# Checks every\n# link.\n#\n# Later.\n`, "Checks every link"],
    ["skipping managed lines", `${SPDX}# Managed by x\n# Does y | z.\n`, "Does y \\| z"],
    ["TODO with no comment", `${SPDX}name: x\n`, TODO],
  ])("%s", (_name, body, want) => {
    tempRepo({ "f.yml": body });
    expect(headerSentence("f.yml", "#")).toBe(want);
  });

  test("a missing file is TODO", () => {
    tempRepo();
    expect(headerSentence("none.yml", "#")).toBe(TODO);
  });
});

describe("owners and readers", { tags: ["sanity"] }, () => {
  const files = {
    ".config/mise/tasks/repo/lint": "node .config/mise/tasks/repo/lib/check.ts tool.toml",
    ".config/mise/tasks/repo/lib/check.ts": "reads tool.toml",
    ".config/mise/tasks/web/build.ts": "x",
    ".config/mise/tasks/web/test": "node .config/mise/tasks/lib/shared.ts",
    ".config/mise/tasks/lib/shared.ts": "reused from .config/mise/tasks/lib/shared.ts",
    ".pre-commit-config.yaml": "args: [tool.toml]",
    "other.txt": "tool.toml",
  };
  const all = Object.keys(files);

  test("a task file is its own task, and a helper belongs to the tasks that run it", () => {
    tempRepo(files);
    expect(owners(all, ".config/mise/tasks/web/build.ts")).toEqual(["web:build"]);
    expect(owners(all, ".config/mise/tasks/repo/lib/check.ts")).toEqual(["repo:lint"]);
    expect(owners(all, ".config/mise/tasks/lib/shared.ts")).toEqual(["web:test"]);
    expect(owners(all, "other.txt")).toEqual([]);
  });

  test("the readers are the tasks and the commit hook that name a file", () => {
    tempRepo(files);
    expect(readers(all, "tool.toml")).toBe("`repo:lint`, the commit hook");
    expect(readers(all, "nobody.toml")).toBeUndefined();
  });
});

describe("triggers", { tags: ["sanity"] }, () => {
  test.each([
    ["on:\n  push:\n    branches: [main, next]\n", "Push to `main`, `next`"],
    ["on:\n  push:\n", "Push to any branch"],
    ["on:\n  pull_request:\n    types: [closed]\n", "PR closed"],
    ["on:\n  pull_request:\n  merge_group:\n", "Pull request; merge queue"],
    ['on:\n  schedule:\n    - cron: "0 6 * * 1"\n', "Schedule `0 6 * * 1` (UTC)"],
    ["on:\n  workflow_call:\n  workflow_dispatch:\n", "Called by other workflows; dispatch"],
    ['on:\n  workflow_run:\n    workflows: ["CI"]\n', "After `CI`"],
    ["on:\n  release:\n", "Release"],
    ["name: x\n", "TODO: no trigger found"],
  ])("%j reads as %j", (body, want) => {
    tempRepo({ "w.yml": body });
    expect(triggers("w.yml")).toBe(want);
  });
});

describe("cells and strip", { tags: ["sanity"] }, () => {
  test("splits a row on unescaped pipes and drops code marks", () => {
    expect(cells("| `a` | b \\| c | d |")).toEqual(["`a`", "b \\| c", "d"]);
    expect(strip("`a`")).toBe("a");
  });
});

const CONFIG =
  "# .config\n\n<!-- table:config -->\n\n| File | Tool | Read by |\n| :--- | :--- | :--- |\n| `gone.toml` | old | x |\n| `kept.toml` | Hand words | stale |\n\n<!-- /table -->\n";

describe("render", { tags: ["sanity"] }, () => {
  test("adds, removes and sorts rows, keeps hand cells and rewrites generated ones", () => {
    const files = {
      ".config/kept.toml": "",
      ".config/new.toml": "",
      ".config/mise/tasks/repo/lint": "kept.toml",
    };
    tempRepo(files);
    expect(render(".config/README.md", CONFIG, Object.keys(files))).toBe(
      "# .config\n\n<!-- table:config -->\n\n| File | Tool | Read by |\n| :--- | :--- | :--- |\n" +
        "| `kept.toml` | Hand words | `repo:lint` |\n" +
        `| \`new.toml\` | ${TODO} | TODO: no task names it; say which reads it |\n\n<!-- /table -->\n`,
    );
  });

  test("seeds workflow and action rows from their files", () => {
    const files = {
      ".github/workflows/ci.yml": `${SPDX}# Runs the checks.\non:\n  push:\n`,
      ".github/actions/setup/action.yml": "description: Sets up | tools\n",
      ".github/actions/bare/action.yaml": "name: bare\n",
      ".github/scripts/s.mjs": "// x\n// y\n/**\n * Does s.\n */\n",
    };
    tempRepo(files);
    const text =
      "<!-- table:workflows -->\n<!-- /table -->\n<!-- table:actions -->\n<!-- /table -->\n";
    const out = render(".github/README.md", text, Object.keys(files));
    expect(out).toContain("| `ci.yml` | Push to any branch | Runs the checks |");
    expect(out).toContain("| `actions/setup` | Sets up \\| tools |");
    expect(out).toContain(`| \`actions/bare\` | ${TODO} |`);
    expect(out).toContain("| `scripts/s.mjs` | Does s |");
  });

  test("a README with no markers stops, naming the table", () => {
    expect(() => render(".config/README.md", "nothing", [])).toThrow(
      ".config/README.md: no <!-- table:config --> ... <!-- /table --> markers",
    );
  });
});

const repo = (config: string): void => {
  tempRepo({
    ".config/README.md": config,
    ".config/kept.toml": "",
    ".config/new.toml": "",
    ".github/README.md":
      "<!-- table:workflows -->\n<!-- /table -->\n<!-- table:actions -->\n<!-- /table -->\n",
  });
};

describe("main", { tags: ["regression"] }, () => {
  test("--check fails on a stale table, a write fixes it, and --todo names each TODO", () => {
    const printed = captureConsole();
    repo(CONFIG);
    expect(main("--check")).toBe(1);
    expect(printed.error).toContain(
      ".config/README.md: its file tables are out of date: run `mise run format`.",
    );
    expect(main("")).toBe(0);
    expect(printed.log).toContain("Wrote .config/README.md");
    expect(readIn(".", ".config/README.md")).not.toContain("gone.toml");
    expect(main("--check")).toBe(0);
    expect(main("--todo")).toBe(1);
    expect(printed.error.at(-1)).toMatch(/^\.config\/README\.md: fill in the TODO: \| `new\.toml`/);
  });
});
