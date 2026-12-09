// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Keeps the dev container's VS Code setup a copy of `.vscode/`, the one source (N-030): writes
 * `customizations.vscode.settings` in devcontainer.json from `.vscode/settings.json`, and
 * `customizations.vscode.extensions` from the recommendations in `.vscode/extensions.json`,
 * leaving the rest of devcontainer.json as it is. With `--check` it writes nothing and fails
 * on any difference. `repo:format` runs it after its formatters.
 *
 * Usage: `node .config/mise/tasks/repo/lib/devcontainer.ts [--check]`
 *
 * @module
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SETTINGS = ".vscode/settings.json";
const EXTENSIONS = ".vscode/extensions.json";
const OUTPUT = ".devcontainer/devcontainer.json";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const readJson = (file: string): Record<string, Json> =>
  JSON.parse(readFileSync(file, "utf8")) as Record<string, Json>;

/** Formats JSON with the repo's formatter, so the file matches what `mise run format` keeps. */
const formatted = (json: string): string => {
  const dir = mkdtempSync(join(tmpdir(), "devcontainer-"));
  try {
    const file = join(dir, "devcontainer.json");
    writeFileSync(file, json);
    const run = spawnSync(
      "pnpm",
      ["exec", "oxfmt", "-c", ".config/oxfmtrc.json", "--write", file],
      {
        encoding: "utf8",
      },
    );
    if (run.status !== 0) throw new Error(`oxfmt failed: ${run.error?.message ?? run.stderr}`);
    return readFileSync(file, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** devcontainer.json with its VS Code settings and extensions copied from `.vscode/`. */
const render = (): string => {
  const container = readJson(OUTPUT);
  const customizations = (container["customizations"] ?? {}) as Record<string, Json>;
  const vscode = (customizations["vscode"] ?? {}) as Record<string, Json>;
  vscode["extensions"] = (readJson(EXTENSIONS)["recommendations"] ?? []) as Json[];
  vscode["settings"] = readJson(SETTINGS);
  customizations["vscode"] = vscode;
  container["customizations"] = customizations;
  return formatted(`${JSON.stringify(container, null, 2)}\n`);
};

/** Writes or checks devcontainer.json. Returns the exit code. */
const main = (check: boolean): number => {
  const json = render();
  if (readFileSync(OUTPUT, "utf8") === json) return 0;
  if (check) {
    console.error(`${OUTPUT} differs from ${SETTINGS} or ${EXTENSIONS}: run \`mise run format\`.`);
    return 1;
  }
  writeFileSync(OUTPUT, json);
  console.log(`Wrote ${OUTPUT}`);
  return 0;
};

process.exitCode = main(process.argv.includes("--check"));
