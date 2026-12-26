// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The dev container's VS Code setup is a copy of .vscode/.
import { describe, expect, test } from "vitest";
import { main } from "../../../../tasks/repo/lib/devcontainer";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { inDir, readIn, tempDir } from "@markurtz/testing/fs";

const SETTINGS = ".vscode/settings.json";
const EXTENSIONS = ".vscode/extensions.json";
const OUTPUT = ".devcontainer/devcontainer.json";

/** A repo with a container file and the two VS Code files. */
const repo = (container: object, extensions: object = { recommendations: ["a.b"] }): string =>
  tempDir({
    [OUTPUT]: JSON.stringify(container),
    [SETTINGS]: JSON.stringify({ "editor.tabSize": 2 }),
    [EXTENSIONS]: JSON.stringify(extensions),
  });

/** The container file a write leaves in a repo. */
const written = (dir: string): string => {
  captureConsole();
  expect(main(false, dir)).toBe(0);
  return readIn(dir, OUTPUT);
};

describe("the container file", { tags: ["sanity"] }, () => {
  test("copies the settings and extensions and keeps the container's other keys", () => {
    const dir = repo({ name: "x", customizations: { vscode: { old: 1 }, other: true } });
    expect(JSON.parse(written(dir))).toEqual({
      name: "x",
      customizations: {
        other: true,
        vscode: { old: 1, extensions: ["a.b"], settings: { "editor.tabSize": 2 } },
      },
    });
  });

  test("adds the customizations a container lacks, and no extensions when none are listed", () => {
    expect(JSON.parse(written(repo({ name: "x" }, {})))).toEqual({
      name: "x",
      customizations: { vscode: { extensions: [], settings: { "editor.tabSize": 2 } } },
    });
  });

  test("a formatter that can't run stops with its error", () => {
    withEnv({ PATH: tempDir() });
    expect(() => main(true, repo({ name: "x" }))).toThrow(/oxfmt failed/);
  });

  test("is formatted with the repo's own config from any folder", () => {
    const dir = repo({ name: "x", forwardPorts: [1, 2] }, {});
    inDir(tempDir());
    // JSON.stringify spreads a list over lines; the repo's formatter keeps a short one on one.
    expect(written(dir)).toContain('\n  "forwardPorts": [1, 2],\n');
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("the checked-in container matches .vscode/", () => {
    captureConsole();
    expect(main(true)).toBe(0);
  });

  test("--check fails on a stale container; a write fixes it", () => {
    const printed = captureConsole();
    const dir = repo({ name: "x" });
    expect(main(true, dir)).toBe(1);
    expect(printed.error[0]).toContain(`${OUTPUT} differs from ${SETTINGS} or ${EXTENSIONS}`);
    expect(main(false, dir)).toBe(0);
    expect(printed.log).toEqual([`Wrote ${OUTPUT}`]);
    expect(JSON.parse(readIn(dir, OUTPUT)).customizations.vscode.extensions).toEqual(["a.b"]);
    expect(main(true, dir)).toBe(0);
  });
});
