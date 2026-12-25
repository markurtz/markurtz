// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The folder READMEs' file tables: rows follow the files, generated cells are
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
} from "../../../../tasks/repo/lib/readmes";
import { captureConsole } from "@markurtz/testing/console";
import { readIn, tempRepo, writeIn } from "@markurtz/testing/fs";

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
    ".mise/tasks/repo/lint": "node .mise/tasks/repo/lib/check.ts tool.toml",
    ".mise/tasks/repo/lib/check.ts": "reads tool.toml",
    ".mise/tasks/web/build.ts": "x",
    ".mise/tasks/web/test": "node .mise/lib/shared.ts",
    ".mise/lib/shared.ts": "reused from .mise/lib/shared.ts",
    ".pre-commit-config.yaml": "args: [tool.toml]",
    "other.txt": "tool.toml",
    "infra/.mise/config.toml":
      '[tasks.format]\nrun = "x"\n\n[tasks.lint]\nrun = "bash .mise/lib/check.sh"\n',
    "infra/.mise/lib/check.sh": "tflint --config lint.hcl",
    "infra/.mise/tasks/plan": "tofu plan plan.hcl",
    "infra/.mise/tasks/apply.ts": "x",
    ".mise/lib/ts/lint.sh": "oxlint -c lint.json",
    // The root's config: its own task, and the template the TypeScript projects' lint extends.
    ".mise/config.toml":
      '[tasks.check]\nrun = "bash .mise/lib/gate.sh"\n\n' +
      '[task_templates."ts:lint"]\nrun = \'bash "$ROOT/.mise/lib/ts/lint.sh"\'\n\n' +
      '[task_templates."ts:test"]\nrun = "vitest"\n',
    ".mise/lib/gate.sh": "runs the gate",
    "apps/web/.mise/config.toml":
      '[tasks.lint]\nextends = "ts:lint"\n\n[tasks.test]\nextends = "ts:test"\n',
    "apps/api/.mise/config.toml": '[tasks.lint]\nextends = "ts:lint"\n',
    "apps/web/.mise/lib/check.sh": "not infra's",
    "apps/web/.mise/tasks/test": "vitest; cover.toml",
    "packages/testing/src/package-config.ts": "reads cover.toml",
  };
  const all = Object.keys(files);

  test("a task file is its own task, and a helper belongs to the tasks that run it", () => {
    tempRepo(files);
    expect(owners(all, ".mise/tasks/web/build.ts")).toEqual(["web:build"]);
    expect(owners(all, ".mise/tasks/repo/lib/check.ts")).toEqual(["repo:lint"]);
    expect(owners(all, ".mise/lib/shared.ts")).toEqual(["web:test"]);
    expect(owners(all, "other.txt")).toEqual([]);
    expect(owners(all, "infra/.mise/tasks/plan")).toEqual(["infra:plan"]);
    expect(owners(all, "infra/.mise/tasks/apply.ts")).toEqual(["infra:apply"]);
    // A helper a template runs belongs to each project's task that extends the template.
    expect(owners(all, ".mise/lib/ts/lint.sh")).toEqual(["web:lint", "api:lint"]);
    expect(owners(all, ".mise/lib/gate.sh")).toEqual(["check"]);
    expect(owners(all, "infra/.mise/lib/check.sh")).toEqual(["infra:lint"]);
    expect(owners(all, "apps/web/.mise/lib/check.sh")).toEqual([]);
    expect(owners(all, "packages/testing/src/package-config.ts")).toEqual(["*:test"]);
  });

  test("the readers are the tasks and the commit hook that name a file", () => {
    tempRepo(files);
    expect(readers(all, "tool.toml")).toBe("`repo:lint`, the commit hook");
    expect(readers(all, "nobody.toml")).toBeUndefined();
    expect(readers(all, "lint.hcl")).toBe("`infra:lint`");
    expect(readers(all, "plan.hcl")).toBe("`infra:plan`");
    expect(readers(all, "lint.json")).toBe("`api:lint`, `web:lint`");
    expect(readers(all, "bash .mise/lib/check.sh")).toBe("`infra:lint`");
    expect(readers(all, "cover.toml")).toBe("every project's `test`");
  });
});

describe("triggers", { tags: ["sanity"] }, () => {
  test.each([
    ["on:\n  push:\n    branches: [main, next]\n", "Push to `main`, `next`"],
    ["on:\n  push:\n    branches:\n      - main\n", "Push to `main`"],
    ["on: push\n", "Push to any branch"],
    ["on: [push, workflow_dispatch]\n", "Push to any branch; dispatch"],
    ["on:\n  pull_request:\n    types:\n      - closed\n", "PR closed"],
    ['on:\n  workflow_run:\n    workflows:\n      - "CI"\n      - Build\n', "After `CI`, `Build`"],
    ["on: [\n", "TODO: no trigger found"],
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
      ".mise/tasks/repo/lint": "kept.toml",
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
      // A quoted description over two lines, as YAML allows.
      ".github/actions/setup/action.yml": 'description: "Sets up | tools:\n  both kinds"\n',
      ".github/actions/bare/action.yaml": "name: bare\n",
      // Not YAML at all: its row waits for a hand, as one with no description does.
      ".github/actions/broken/action.yml": "description: [unclosed\n",
      ".github/scripts/s.mjs": "// x\n// y\n/**\n * Does s.\n */\n",
    };
    tempRepo(files);
    const text =
      "<!-- table:workflows -->\n<!-- /table -->\n<!-- table:actions -->\n<!-- /table -->\n";
    const out = render(".github/WORKFLOWS.md", text, Object.keys(files));
    expect(out).toContain("| `ci.yml` | Push to any branch | Runs the checks |");
    expect(out).toContain("| `actions/setup` | Sets up \\| tools: both kinds |");
    expect(out).toContain(`| \`actions/bare\` | ${TODO} |`);
    expect(out).toContain(`| \`actions/broken\` | ${TODO} |`);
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
    ".github/WORKFLOWS.md":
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

  test("--todo reads the managed tables only, and an unknown argument writes nothing", () => {
    const printed = captureConsole();
    repo(CONFIG);
    expect(main("")).toBe(0);
    const filled = readIn(".", ".config/README.md").replaceAll("TODO", "done");
    writeIn(".", ".config/README.md", `${filled}\n| \`hand.toml\` | TODO: a table of my own |\n`);
    expect(main("--todo")).toBe(0);
    writeIn(".", ".config/README.md", "stale");
    expect(main("--write")).toBe(2);
    expect(printed.error.at(-1)).toBe(
      "readmes.ts: unknown argument --write; use --check, --todo or none to write",
    );
    expect(readIn(".", ".config/README.md")).toBe("stale");
  });
});
