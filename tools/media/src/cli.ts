// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The `media` command: `media <group> <command> <what> [flags]`. `media` alone, or a group
 * alone, prints its help, and every command takes `--help`. bin/media runs this.
 *
 * Exit codes: 0 OK, 1 failed, 2 usage error, 3 needed an answer it couldn't get.
 *
 * @module
 */

import { commandHelp, type Group, groupHelp, parse, toolHelp, UsageError } from "./shared/args.ts";
import { catalogGroup } from "./catalog/index.ts";
import { metaGroup } from "./meta/index.ts";
import { syncGroup } from "./sync/index.ts";
import { terminalAsk, Unanswered } from "./shared/ask.ts";
import { EXIT, Output, type Sink } from "./shared/output.ts";

/** Every group, in the order help lists them. */
export const GROUPS: readonly Group[] = [metaGroup, catalogGroup, syncGroup];

const isHelp = (word: string | undefined): boolean =>
  word === undefined || word === "--help" || word === "-h" || word === "help";

/** Runs the command the arguments name and returns its exit code. */
export const main = async (
  args: readonly string[],
  out: Sink = process.stdout,
  err: Sink = process.stderr,
  ask: (question: string) => Promise<boolean | undefined> = terminalAsk,
): Promise<number> => {
  const json = args.includes("--json");
  const output = new Output({ json, quiet: args.includes("--quiet") }, out, err);
  const [groupName, commandName, ...rest] = args;
  try {
    if (isHelp(groupName)) {
      out.write(`${toolHelp(GROUPS)}\n`);
      return EXIT.ok;
    }
    const group = GROUPS.find((g) => g.name === groupName);
    if (!group)
      throw new UsageError(
        `no group "${groupName}": the groups are ${GROUPS.map((g) => g.name).join(", ")}`,
        "media --help",
      );
    if (isHelp(commandName)) {
      out.write(`${groupHelp(group)}\n`);
      return EXIT.ok;
    }
    const named = group.commands.find((c) => c.name === commandName);
    const command = named ?? group.commands.find((c) => c.name === group.default);
    const words = named ? rest : [commandName as string, ...rest];
    const hint = `media ${group.name} --help`;
    if (!command)
      throw new UsageError(
        `no command "${commandName}" in ${group.name}: its commands are ${group.commands.map((c) => c.name).join(", ")}`,
        hint,
      );
    const parsed = parse(command, words, `media ${group.name} ${command.name} --help`);
    if (parsed.flags["help"] === true) {
      out.write(`${commandHelp(group, command)}\n`);
      return EXIT.ok;
    }
    return await command.run({ ...parsed, output, ask, line: ["media", ...args].join(" ") });
  } catch (error) {
    if (error instanceof UsageError) {
      err.write(`media: ${error.message}\nSee \`${error.hint}\`.\n`);
      return EXIT.usage;
    }
    if (error instanceof Unanswered) {
      err.write(`media: ${error.message}\n`);
      return EXIT.unanswered;
    }
    err.write(`media: ${(error as Error).message}\n`);
    return EXIT.failed;
  }
};

/* v8 ignore next 4 -- runs only as the command, which the integration tests cover */
if (import.meta.main) {
  if (process.env["MEDIA_CWD"]) process.chdir(process.env["MEDIA_CWD"]);
  process.exitCode = await main(process.argv.slice(2));
}
