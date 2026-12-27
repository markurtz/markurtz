// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The one report comment pr-report.yml keeps on a PR: found by its marker among the bot's
// comments, rewritten after each run, and added when it isn't there; its content line. The block
// labels a PR gets from the paths it changes.
import { describe, expect, test } from "vitest";
import { syncLabels, upsertReport } from "../../../scripts/pr-report.mjs";
import { fakeScript } from "../../helpers/github-script";

const RUN = { number: 4, conclusion: "success", runUrl: "https://example.test/run" };
/** The marker the report comment starts with, and the report for RUN: the run, linked. */
const MARKER = "<!-- pr-report -->";
const BODY = `${MARKER}\n### PR report\n\n- **CI:** [success](https://example.test/run)`;

describe("upsertReport", { tags: ["sanity"] }, () => {
  test("rewrites the bot's own report comment", async () => {
    const fake = fakeScript({
      lists: {
        "issues.listComments": [
          { id: 1, user: { type: "User" }, body: `${MARKER} quoted by a person` },
          { id: 2, user: { type: "Bot" }, body: "another bot" },
          { id: 3, user: { type: "Bot" }, body: `${MARKER}\nold` },
        ],
      },
    });
    expect(await upsertReport(fake.api, RUN)).toBe("updated");
    expect(fake.writes).toEqual([
      ["issues.updateComment", { owner: "o", repo: "r", comment_id: 3, body: BODY }],
    ]);
  });

  test("adds the report when the bot has none yet", async () => {
    const fake = fakeScript({
      lists: { "issues.listComments": [{ id: 1, user: null, body: null }] },
    });
    expect(await upsertReport(fake.api, RUN)).toBe("created");
    expect(fake.writes).toEqual([
      ["issues.createComment", { owner: "o", repo: "r", issue_number: 4, body: BODY }],
    ]);
  });
});

/** pr.yml's Released code job, with the step that ran: "live", "wait" or neither. */
const job = (ran: string) => ({
  name: "Released code",
  steps: [
    { name: "Content goes live on merge", conclusion: ran === "live" ? "success" : "skipped" },
    { name: "Content waits for a release", conclusion: ran === "wait" ? "success" : "skipped" },
  ],
});

/** The report written for a run with these jobs. */
const body = async (jobs: object[]) => {
  const fake = fakeScript({ lists: { "actions.listJobsForWorkflowRun": jobs } });
  await upsertReport(fake.api, { ...RUN, runId: 12 });
  return String(fake.writes[0]?.[1]["body"]);
};

describe("the content line", { tags: ["sanity"] }, () => {
  test("says whether the content goes live on merge, from the step that ran", async () => {
    expect(await body([job("live")])).toBe(
      `${BODY}\n- **Content:** goes live on markurtz.com when this merges`,
    );
    expect(await body([job("wait")])).toMatch(/\n- \*\*Content:\*\* .*waits/);
    expect(await body([job("none")])).toBe(BODY);
    expect(await body([{ name: "Other" }])).toBe(BODY);
  });

  test("the report reads the run's jobs and adds the line", async () => {
    const fake = fakeScript({ lists: { "actions.listJobsForWorkflowRun": [job("live")] } });
    expect(await upsertReport(fake.api, { ...RUN, runId: 12 })).toBe("created");
    expect(fake.reads).toContainEqual([
      "actions.listJobsForWorkflowRun",
      { owner: "o", repo: "r", run_id: 12, per_page: 100 },
    ]);
    expect(fake.writes[0]?.[1]).toMatchObject({
      body: `${BODY}\n- **Content:** goes live on markurtz.com when this merges`,
    });
  });
});

const FILTERS = `# The paths of each block.
all:
  - ".github/workflows/**"
repo:
  - "**"
web:
  - "apps/web/**"
  - 'tsconfig.json'
docs:
  - "**/*.md"
`;

/** The block labels a PR that changes these files gets, by a filters file's text. */
const labelsOf = async (filters: string, files: string[]): Promise<string[]> => {
  const fake = fakeScript({
    lists: { "pulls.listFiles": files.map((filename) => ({ filename })) },
  });
  return (await syncLabels(fake.api, { number: 4, filters })).added;
};

describe("the block labels", { tags: ["sanity"] }, () => {
  test("the list reads as each block's patterns, and any other line is named", async () => {
    // A file for each pattern of the list; `all` and `repo` match, and get no label.
    expect(await labelsOf(FILTERS, [".github/workflows/ci.yml"])).toEqual([]);
    expect(await labelsOf(FILTERS, ["apps/web/a.ts"])).toEqual(["block:web"]);
    expect(await labelsOf(FILTERS, ["tsconfig.json"])).toEqual(["block:web"]);
    expect(await labelsOf(FILTERS, ["notes/a.md"])).toEqual(["block:docs"]);
    await expect(labelsOf("web:\n  - apps/web/**\n", [])).rejects.toThrow(
      "filters.yml:2: neither a block nor a quoted path",
    );
    await expect(labelsOf('  - "a"\n', [])).rejects.toThrow("filters.yml:1");
  });

  test.each([
    ["apps/web/src/a.ts", "apps/web/**", true],
    ["apps/web/.mise/config.toml", "apps/web/**", true],
    ["apps/website/a.ts", "apps/web/**", false],
    ["tsconfig.json", "tsconfig.json", true],
    ["apps/web/tsconfig.json", "tsconfig.json", false],
    ["tsconfigXjson", "tsconfig.json", false],
    ["README.md", "**/*.md", true],
    ["docs/a/b.md", "**/*.md", true],
    ["docs/a.mdx", "**/*.md", false],
    ["a/b.ts", "a/*.ts", true],
    ["a/b/c.ts", "a/*.ts", false],
    ["anything/at/.all", "**", true],
    ["CHANGELOG.md", "!**/CHANGELOG.md", false],
    ["README.md", "!**/CHANGELOG.md", true],
  ])("%s against %s is %s", async (path, pattern, matches) => {
    expect(await labelsOf(`x:\n  - "${pattern}"\n`, [path])).toEqual(matches ? ["block:x"] : []);
  });

  test("a change gets a label for each block it touches, never for all or repo", async () => {
    expect(
      await labelsOf(FILTERS, ["apps/web/.mise/README.md", ".github/workflows/ci.yml"]),
    ).toEqual(["block:web", "block:docs"]);
    expect(await labelsOf(FILTERS, ["LICENSE"])).toEqual([]);
    expect(await labelsOf(FILTERS, [])).toEqual([]);
  });

  test("syncLabels adds the labels the PR lacks and takes off the block labels that no longer apply", async () => {
    const fake = fakeScript({
      lists: {
        "pulls.listFiles": [
          { filename: "notes/a.txt", previous_filename: "apps/web/a.txt" },
          { filename: "docs/a.md" },
        ],
        "issues.listLabelsOnIssue": [{ name: "block:web" }, { name: "block:api" }, { name: "bug" }],
      },
    });
    expect(await syncLabels(fake.api, { number: 4, filters: FILTERS })).toEqual({
      added: ["block:docs"],
      removed: ["block:api"],
    });
    expect(fake.writes).toEqual([
      ["issues.addLabels", { owner: "o", repo: "r", issue_number: 4, labels: ["block:docs"] }],
      ["issues.removeLabel", { owner: "o", repo: "r", issue_number: 4, name: "block:api" }],
    ]);
  });

  test("a PR whose labels already fit is left alone", async () => {
    const fake = fakeScript({
      lists: {
        "pulls.listFiles": [{ filename: "apps/web/a.ts" }],
        "issues.listLabelsOnIssue": [{ name: "block:web" }, { name: "ci:full" }],
      },
    });
    expect(await syncLabels(fake.api, { number: 4, filters: FILTERS })).toEqual({
      added: [],
      removed: [],
    });
    expect(fake.writes).toEqual([]);
  });
});
