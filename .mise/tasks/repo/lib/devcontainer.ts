// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Keeps the dev container's VS Code setup a copy of `.vscode/`, the one source: writes
 * `customizations.vscode.settings` in devcontainer.json from `.vscode/settings.json`, and
 * `customizations.vscode.extensions` from the recommendations in `.vscode/extensions.json`,
 * leaving the rest of devcontainer.json as it is. With `--check` it writes nothing and fails
 * on any difference. `repo:format` runs it after its formatters.
 *
 * Usage: `node .mise/tasks/repo/lib/devcontainer.ts [--check]`
 *
 * @module
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SETTINGS = ".vscode/settings.json";
export const EXTENSIONS = ".vscode/extensions.json";
export const OUTPUT = ".devcontainer/devcontainer.json";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const readJson = (file: string): Record<string, Json> =>
  JSON.parse(readFileSync(file, "utf8")) as Record<string, Json>;

/** The repo this script is in, whose oxfmt and config format the file wherever it is run from. */
const REPO = fileURLToPath(new URL("../../../../", import.meta.url));

/** Formats JSON with the repo's formatter, so the file matches what `mise run format` keeps. */
export const formatted = (json: string): string => {
  const dir = mkdtempSync(join(tmpdir(), "devcontainer-"));
  try {
    const file = join(dir, "devcontainer.json");
    writeFileSync(file, json);
    const run = spawnSync(
      "pnpm",
      ["exec", "oxfmt", "-c", join(REPO, ".config/oxfmtrc.json"), "--write", file],
      { cwd: REPO, encoding: "utf8" },
    );
    if (run.status !== 0) throw new Error(`oxfmt failed: ${run.error?.message ?? run.stderr}`);
    return readFileSync(file, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** devcontainer.json with its VS Code settings and extensions copied from `.vscode/`. */
export const render = (root = "."): string => {
  const container = readJson(join(root, OUTPUT));
  const customizations = (container["customizations"] ?? {}) as Record<string, Json>;
  const vscode = (customizations["vscode"] ?? {}) as Record<string, Json>;
  vscode["extensions"] = (readJson(join(root, EXTENSIONS))["recommendations"] ?? []) as Json[];
  vscode["settings"] = readJson(join(root, SETTINGS));
  customizations["vscode"] = vscode;
  container["customizations"] = customizations;
  return formatted(`${JSON.stringify(container, null, 2)}\n`);
};

/** Writes or checks devcontainer.json. Returns the exit code. */
export const main = (check: boolean, root = "."): number => {
  const json = render(root);
  if (readFileSync(join(root, OUTPUT), "utf8") === json) return 0;
  if (check) {
    console.error(`${OUTPUT} differs from ${SETTINGS} or ${EXTENSIONS}: run \`mise run format\`.`);
    return 1;
  }
  writeFileSync(join(root, OUTPUT), json);
  console.log(`Wrote ${OUTPUT}`);
  return 0;
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.includes("--check"));
