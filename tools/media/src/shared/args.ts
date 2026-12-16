// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Commands, their flags and their help. Every flag a command takes is declared here with its
 * help, so the help, the parser and the command can never disagree.
 *
 * @module
 */

import { parseArgs } from "node:util";
import type { Output } from "./output.ts";

/** A flag: a switch, or one that takes a value (and maybe repeats). */
export interface Flag {
  readonly help: string;
  /** The value's name in help, for a flag that takes one. */
  readonly value?: string;
  readonly multiple?: boolean;
  readonly short?: string;
}

/** A flag every command takes. */
export const SHARED_FLAGS = {
  "dry-run": { help: "Show what would change and change nothing" },
  yes: { help: "Go ahead without asking" },
  json: { help: "Print one JSON result, with no progress bars" },
  quiet: { help: "Print only the summary" },
  dev: { help: "Use the dev records and buckets (production otherwise)" },
  help: { help: "Print this help", short: "h" },
} as const satisfies Record<string, Flag>;

/** What a command gets: its flags' values and its words. */
export interface Parsed {
  readonly flags: Readonly<Record<string, string | boolean | string[] | undefined>>;
  readonly words: readonly string[];
}

/** What a command needs to run. */
export interface Context extends Parsed {
  readonly output: Output;
  /** The command as typed, such as `media catalog set …`, for a record's history. */
  readonly line?: string;
  /** Asks a yes-or-no question; undefined when no one is there to answer. */
  readonly ask?: (question: string) => Promise<boolean | undefined>;
}

/** One command of a group. */
export interface Command {
  readonly name: string;
  readonly summary: string;
  /** What follows the command's name, such as `<files or folders…>`. */
  readonly usage: string;
  readonly flags: Readonly<Record<string, Flag>>;
  /** Lines after the flags, such as examples. */
  readonly more?: readonly string[];
  /** Runs it and returns the exit code. */
  run(ctx: Context): Promise<number>;
}

/** A group of commands. */
export interface Group {
  readonly name: string;
  readonly summary: string;
  readonly commands: readonly Command[];
  /** The command run when the word after the group names none, such as `media sync <folder>`. */
  readonly default?: string;
}

/** A mistake in how a command was typed: exit code 2. */
export class UsageError extends Error {
  readonly hint: string;
  constructor(message: string, hint: string) {
    super(message);
    this.hint = hint;
  }
}

/** Parses a command's arguments against its flags and the shared ones. */
export const parse = (command: Command, args: readonly string[], hint: string): Parsed => {
  const all: Record<string, Flag> = { ...command.flags, ...SHARED_FLAGS };
  const options = Object.fromEntries(
    Object.entries(all).map(([name, f]) => [
      name,
      {
        type: f.value ? ("string" as const) : ("boolean" as const),
        multiple: f.multiple ?? false,
        ...(f.short ? { short: f.short } : {}),
      },
    ]),
  );
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      options,
      allowPositionals: true,
      strict: true,
    });
    return { flags: values as Parsed["flags"], words: positionals };
  } catch (error) {
    throw new UsageError((error as Error).message.replace(/\. To specify .*$/s, ""), hint);
  }
};

/** Help lines for a set of flags, lined up. */
const flagLines = (flags: Readonly<Record<string, Flag>>): string[] => {
  const left = Object.entries(flags).map(([name, f]) => {
    const short = f.short ? `-${f.short}, ` : "";
    return [`${short}--${name}${f.value ? ` <${f.value}>` : ""}`, f.help] as const;
  });
  const width = Math.max(...left.map(([l]) => l.length));
  return left.map(([l, h]) => `  ${l.padEnd(width)}  ${h}`);
};

/** A command's help. */
export const commandHelp = (group: Group, command: Command): string =>
  [
    `media ${group.name} ${command.name} ${command.usage}`.trimEnd(),
    "",
    command.summary,
    "",
    ...(Object.keys(command.flags).length ? ["Flags:", ...flagLines(command.flags), ""] : []),
    "Every command also takes:",
    ...flagLines(SHARED_FLAGS),
    ...(command.more?.length ? ["", ...command.more] : []),
  ].join("\n");

/** A group's help. */
export const groupHelp = (group: Group): string => {
  const width = Math.max(...group.commands.map((c) => c.name.length));
  return [
    `media ${group.name} <command> [flags]`,
    "",
    group.summary,
    "",
    "Commands:",
    ...group.commands.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`),
    "",
    ...group.commands.flatMap((c) =>
      c.name === group.default
        ? [`\`media ${group.name} ${c.usage}\` is short for \`media ${group.name} ${c.name}\`.`, ""]
        : [],
    ),
    `Run \`media ${group.name} <command> --help\` for a command's flags.`,
  ].join("\n");
};

/** The whole tool's help. */
export const toolHelp = (groups: readonly Group[]): string => {
  const width = Math.max(...groups.map((g) => g.name.length));
  return [
    "media <group> <command> <what> [flags]",
    "",
    "Mark's media toolkit: fixes the facts inside files, keeps the site's items, and uploads.",
    "",
    "Groups:",
    ...groups.map((g) => `  ${g.name.padEnd(width)}  ${g.summary}`),
    "",
    "Run `media <group>` for its commands, and add --help to any command for its flags.",
    "Exit codes: 0 OK, 1 failed, 2 usage error, 3 needed an answer it couldn't get.",
  ].join("\n");
};
