// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The media tool, run on Mark's laptop (N-129).
 *
 *   node scripts/media/cli.ts prepare <folder> --prefix <name> [--start 1]
 *       Strips metadata, writes WebP widths, stores them and records them in content/media.yaml.
 *   node scripts/media/cli.ts list [prefix]
 *       Lists what the storage holds.
 *
 * MEDIA_DRIVER=r2 with the R2_* keys in .env stores in the bucket; otherwise files go to
 * public/media/.
 *
 * @module
 */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { prepareFolder, record } from "./prepare.ts";
import { storageFromEnv, type Storage } from "./storage.ts";

const MEDIA_YAML = "content/media.yaml";

const USAGE = `Usage:
  media prepare <folder> --prefix <name> [--start <n>]
  media list [prefix]`;

/** Runs one command. Returns the exit code. */
export const main = async (
  args: readonly string[],
  storage: Storage = storageFromEnv(),
): Promise<number> => {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      prefix: { type: "string" },
      start: { type: "string", default: "1" },
      help: { type: "boolean" },
    },
  });
  const [command, arg] = positionals;
  if (values.help || !command) {
    console.log(USAGE);
    return command ? 0 : 2;
  }
  if (command === "list") {
    for (const key of await storage.list(arg ?? "")) console.log(key);
    return 0;
  }
  if (command === "prepare") {
    if (!arg || !values.prefix) {
      console.error(USAGE);
      return 2;
    }
    const done = await prepareFolder(arg, values.prefix, storage, Number(values.start));
    writeFileSync(MEDIA_YAML, record(readFileSync(MEDIA_YAML, "utf8"), done));
    console.log(`Prepared ${done.length} photos into ${storage.name}; recorded in ${MEDIA_YAML}.`);
    return 0;
  }
  console.error(`Unknown command: ${command}\n${USAGE}`);
  return 2;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2));
