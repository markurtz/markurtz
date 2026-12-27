// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The folder READMEs' file tables: rows follow the files, generated cells are
// rewritten every time, hand-written cells are kept, and a new row is seeded from the file.
import { describe, expect, test } from "vitest";
import { fill, main } from "../../../../tasks/repo/lib/readmes";
import { captureConsole } from "@markurtz/testing/console";
import { readIn, tempRepo, writeIn } from "@markurtz/testing/fs";

const SPDX = "# SPDX-License-Identifier: Apache-2.0\n# SPDX-FileCopyrightText: x\n";

/** What a cell that waits for a hand says. */
const TODO = "TODO: describe it";

/** The two READMEs with empty tables. */
const EMPTY = {
  ".config/README.md": "<!-- table:config -->\n<!-- /table -->\n",
  ".github/WORKFLOWS.md":
    "<!-- table:workflows -->\n<!-- /table -->\n<!-- table:actions -->\n<!-- /table -->\n",
};

/** A repo with these files, its tables written: each README's text. */
const written = (files: Record<string, string>): { config: string; workflows: string } => {
  captureConsole();
  tempRepo({ ...EMPTY, ...files });
  expect(main("")).toBe(0);
  return {
    config: readIn(".", ".config/README.md"),
    workflows: readIn(".", ".github/WORKFLOWS.md"),
  };
};

/** A table row's cells, split where a pipe isn't escaped. */
const cells = (line: string): string[] =>
  line
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

/** A table row's cells after its key, or undefined when the table has no such row. */
const rowOf = (text: string, key: string): string[] | undefined =>
  text
    .split("\n")
    .filter((line) => line.startsWith(`| \`${key}\` |`))
    .map((line) => cells(line).slice(1))[0];

describe("a new row's words, from the file's header comment", { tags: ["sanity"] }, () => {
  test.each([
    ["the first sentence", `${SPDX}#\n# Builds the site. Then more.\n`, "Builds the site"],
    ["up to a colon", `${SPDX}# Runs these: a, b\n`, "Runs these"],
    ["across lines", `${SPDX}# Checks every\n# link.\n#\n# Later.\n`, "Checks every link"],
    ["skipping managed lines", `${SPDX}# Managed by x\n# Does y | z.\n`, "Does y \\| z"],
    ["TODO with no comment", `${SPDX}name: x\n`, TODO],
  ])("%s", (_name, body, want) => {
    const { workflows } = written({ ".github/workflows/f.yml": body });
    expect(rowOf(workflows, "f.yml")?.[1]).toBe(want);
  });
});

describe("who reads a config file", { tags: ["sanity"] }, () => {
  const files = {
    ".mise/tasks/repo/lint": "node .mise/tasks/repo/lib/check.ts tool.toml",
    ".mise/tasks/repo/lib/check.ts": "reads tool.toml and helper.toml",
    ".mise/tasks/web/build.ts": "reads build.toml",
    ".mise/tasks/web/test": "node .mise/lib/shared.ts",
    ".mise/lib/shared.ts": "reused from .mise/lib/shared.ts, reads shared.toml",
    ".pre-commit-config.yaml": "args: [tool.toml]",
    "other.txt": "tool.toml, nobody.toml",
    "infra/.mise/config.toml":
      '[tasks.format]\nrun = "x"\n\n[tasks.lint]\nrun = "bash .mise/lib/check.sh"\n\n[tasks.scan]\nrun = "trivy --config scan.yaml"\n',
    "infra/.mise/lib/check.sh": "tflint --config lint.hcl",
    "infra/.mise/tasks/plan": "tofu plan plan.hcl",
    "infra/.mise/tasks/apply.ts": "reads apply.toml",
    ".mise/lib/ts/lint.sh": "oxlint -c lint.json",
    // The root's config: its own task, and the template the TypeScript projects' lint extends.
    ".mise/config.toml":
      '[tasks.check]\nrun = "bash .mise/lib/gate.sh"\n\n' +
      '[task_templates."ts:lint"]\nrun = \'bash "$ROOT/.mise/lib/ts/lint.sh"\'\n\n' +
      '[task_templates."ts:test"]\nrun = "vitest"\n',
    ".mise/lib/gate.sh": "runs the gate, reads gate.toml",
    "apps/web/.mise/config.toml":
      '[tasks.lint]\nextends = "ts:lint"\n\n[tasks.test]\nextends = "ts:test"\n',
    "apps/api/.mise/config.toml": '[tasks.lint]\nextends = "ts:lint"\n',
    "apps/web/.mise/lib/check.sh": "not infra's, reads orphan.toml",
    "apps/web/.mise/tasks/test": "vitest; cover.toml",
    "packages/testing/src/package-config.ts": "reads cover.toml",
  };
  const NOBODY = "TODO: no task names it; say which reads it";
  /** The Read by cell of a config file's row. */
  const readers = (name: string): string | undefined =>
    rowOf(written({ ...files, [`.config/${name}`]: "" }).config, name)?.[1];

  test.each([
    // A task file is its own task, and a helper belongs to the tasks that run it.
    ["build.toml", "`web:build`"],
    ["helper.toml", "`repo:lint`"],
    ["shared.toml", "`web:test`"],
    ["plan.hcl", "`infra:plan`"],
    ["apply.toml", "`infra:apply`"],
    // A helper a template runs belongs to each project's task that extends the template.
    ["lint.json", "`api:lint`, `web:lint`"],
    ["gate.toml", "`check`"],
    ["lint.hcl", "`infra:lint`"],
    // A task set in a config file reads what its run line names.
    ["scan.yaml", "`infra:scan`"],
    // A project's helper that none of its tasks runs has no task, and a plain file is no reader.
    ["orphan.toml", NOBODY],
    ["nobody.toml", NOBODY],
    // The tasks and the commit hook that name a file.
    ["tool.toml", "`repo:lint`, the commit hook"],
    ["cover.toml", "every project's `test`"],
  ])("%s is read by %s", (name, want) => {
    expect(readers(name)).toBe(want);
  });
});

describe("a workflow's triggers", { tags: ["sanity"] }, () => {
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
    const { workflows } = written({ ".github/workflows/w.yml": body });
    expect(rowOf(workflows, "w.yml")?.[0]).toBe(want);
  });
});

const CONFIG =
  "# .config\n\n<!-- table:config -->\n\n| File | Tool | Read by |\n| :--- | :--- | :--- |\n| `gone.toml` | old | x |\n| `kept.toml` | Hand words | stale |\n\n<!-- /table -->\n";

describe("the tables", { tags: ["sanity"] }, () => {
  test("adds, removes and sorts rows, keeps hand cells and rewrites generated ones", () => {
    const { config } = written({
      ".config/README.md": CONFIG,
      ".config/kept.toml": "",
      ".config/new.toml": "",
      ".mise/tasks/repo/lint": "kept.toml",
    });
    expect(config).toBe(
      "# .config\n\n<!-- table:config -->\n\n| File | Tool | Read by |\n| :--- | :--- | :--- |\n" +
        "| `kept.toml` | Hand words | `repo:lint` |\n" +
        `| \`new.toml\` | ${TODO} | TODO: no task names it; say which reads it |\n\n<!-- /table -->\n`,
    );
  });

  test("a hand-written cell keeps the escaped pipe in it", () => {
    const { config } = written({
      ".config/README.md": CONFIG.replace("Hand words", "b \\| c"),
      ".config/kept.toml": "",
    });
    expect(rowOf(config, "kept.toml")).toEqual(["b \\| c", "stale"]);
  });

  test("seeds workflow and action rows from their files", () => {
    const { workflows: out } = written({
      ".github/workflows/ci.yml": `${SPDX}# Runs the checks.\non:\n  push:\n`,
      // A quoted description over two lines, as YAML allows.
      ".github/actions/setup/action.yml": 'description: "Sets up | tools:\n  both kinds"\n',
      ".github/actions/bare/action.yaml": "name: bare\n",
      // Not YAML at all: its row waits for a hand, as one with no description does.
      ".github/actions/broken/action.yml": "description: [unclosed\n",
      ".github/scripts/s.mjs": "// x\n// y\n/**\n * Does s.\n */\n",
    });
    expect(out).toContain("| `ci.yml` | Push to any branch | Runs the checks |");
    expect(out).toContain("| `actions/setup` | Sets up \\| tools: both kinds |");
    expect(out).toContain(`| \`actions/bare\` | ${TODO} |`);
    expect(out).toContain(`| \`actions/broken\` | ${TODO} |`);
    expect(out).toContain("| `scripts/s.mjs` | Does s |");
  });

  test("a README with no markers stops, naming the table", () => {
    tempRepo({ ...EMPTY, ".config/README.md": "nothing" });
    expect(() => main("")).toThrow(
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

describe("fill", { tags: ["sanity"] }, () => {
  test("replaces a block on lines of its own and keeps everything around it", () => {
    const readme = "top\n<!-- >>> site:a -->\nold\n<!-- <<< site:a -->\nbottom\n";
    expect(fill(readme, { a: "new" }, "site", "README.md")).toBe(
      "top\n<!-- >>> site:a -->\nnew\n<!-- <<< site:a -->\nbottom\n",
    );
  });

  test("an empty block on lines of its own gets its body on a line of its own", () => {
    expect(
      fill("<!-- >>> site:a -->\n<!-- <<< site:a -->", { a: "new" }, "site", "README.md"),
    ).toBe("<!-- >>> site:a -->\nnew\n<!-- <<< site:a -->");
  });

  test("replaces a block inside a sentence and keeps it inline", () => {
    const readme = "I made <!-- >>> site:a -->old<!-- <<< site:a -->, then more.";
    expect(fill(readme, { a: "x and y" }, "site", "README.md")).toBe(
      "I made <!-- >>> site:a -->x and y<!-- <<< site:a -->, then more.",
    );
  });

  test("a block with no markers stops, naming it", () => {
    expect(() => fill("nothing", { featured: "x" }, "guide", "docs/GUIDE.md")).toThrow(
      "docs/GUIDE.md has no guide:featured block",
    );
  });
});
