// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Flags and help, from one declaration per command.
import { describe, expect, test } from "vitest";
import {
  type Command,
  commandHelp,
  type Group,
  groupHelp,
  parse,
  toolHelp,
  UsageError,
} from "../../../src/shared/args.ts";

const command: Command = {
  name: "do",
  summary: "Does it",
  usage: "<files…>",
  flags: {
    tag: { value: "tag", multiple: true, help: "A tag" },
    out: { value: "file", short: "o", help: "Where" },
  },
  more: ["Example: media g do x"],
  run: () => Promise.resolve(0),
};
const bare: Command = { ...command, name: "bare", usage: "", flags: {}, more: [] };
const group: Group = { name: "g", summary: "A group", commands: [command, bare] };

describe("args", { tags: ["sanity"] }, () => {
  test("parses flags, repeats, shorts and words", () => {
    expect(
      parse(command, ["a", "--tag", "x", "--tag=y", "-o", "f.csv", "--dry-run", "b"], "h"),
    ).toEqual({
      flags: { tag: ["x", "y"], out: "f.csv", "dry-run": true },
      words: ["a", "b"],
    });
  });

  test("an unknown flag or a missing value is a usage error with a hint", () => {
    expect(() => parse(command, ["--nope"], "media g do --help")).toThrow(UsageError);
    expect(() => parse(command, ["--out"], "media g do --help")).toThrow(
      expect.objectContaining({
        hint: "media g do --help",
        message: expect.stringMatching(/--out/),
      }),
    );
  });

  test("help for the tool, a group and a command", () => {
    expect(toolHelp([group])).toContain("  g  A group");
    expect(groupHelp(group)).toContain("  do    Does it");
    const help = commandHelp(group, command);
    expect(help).toContain("media g do <files…>");
    expect(help).toContain("  --tag <tag>       A tag");
    expect(help).toContain("  -o, --out <file>  Where");
    expect(help).toContain("  -h, --help  Print this help");
    expect(help.endsWith("Example: media g do x")).toBe(true);
    expect(commandHelp(group, bare).startsWith("media g bare\n")).toBe(true);
  });
});
