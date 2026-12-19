// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// .github/security-insights.yml is a public statement of which scanners run. Every tool it lists
// must appear in a workflow, an action or a mise task, so a removed scanner can't stay claimed.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { actions, workflows } from "../helpers/workflows";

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

describe("security-insights.yml names only tools that run", { tags: ["smoke"] }, () => {
  test("each listed tool appears in a workflow, an action or a task", () => {
    const sources = [
      ...[...workflows(), ...actions()].map((f) => code(f.text)),
      ...filesUnder(TASKS).map((f) => code(readFileSync(f, "utf8"))),
    ]
      .join("\n")
      .toLowerCase();
    const missing = toolsOf(readFileSync(INSIGHTS, "utf8")).filter(
      (name) => !sources.includes(name.toLowerCase()),
    );
    expect(missing).toEqual([]);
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
