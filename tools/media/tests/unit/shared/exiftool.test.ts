// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The long-running exiftool: commands in turn, answers and errors, and stopping.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { argLine, ExifTool, ExifTools } from "../../../src/shared/exiftool.ts";
import { scratch } from "../../helpers/media.ts";

describe("exiftool", { tags: ["sanity"] }, () => {
  test("argument lines: plain, or C strings for line breaks and backslashes", () => {
    expect(argLine("-Title=Harbor")).toBe("-Title=Harbor");
    expect(argLine("-Title=a\nb\\c\r")).toBe("#[CSTR]-Title=a\\nb\\\\c\\r");
  });

  test("answers commands in turn, with stdout and stderr apart", async () => {
    const tool = new ExifTool();
    const [ver, missing, none] = await Promise.all([
      tool.run(["-ver"]),
      tool.run(["/no/such/file.jpg"]),
      tool.json(["-q", "-q", "/no/such/file.jpg"]),
    ]);
    expect(ver.out).toMatch(/^\d+\.\d+/);
    expect(missing.err).toMatch(/File not found/);
    expect(none).toEqual([]);
    await tool.close();
    await expect(tool.run(["-ver"])).rejects.toThrow(/stopped/);
    await tool.close();
  });

  test("several run commands side by side, each to the least busy", async () => {
    expect(new ExifTool("true").lanes).toBe(1);
    const tools = new ExifTools("exiftool", 3);
    expect(tools.lanes).toBe(3);
    const answers = await Promise.all(Array.from({ length: 7 }, () => tools.run(["-ver"])));
    expect(answers.every((a) => /^\d+\.\d+/.test(a.out))).toBe(true);
    expect((await tools.json(["-q", "-q", "/no/such/file.jpg"])).length).toBe(0);
    await tools.close();
    await expect(tools.run(["-ver"])).rejects.toThrow(/stopped/);
    expect(new ExifTools("true", 0).lanes).toBe(1);
  });

  test("a missing program fails every command", async () => {
    const tool = new ExifTool("/no/such/exiftool");
    await expect(tool.run(["-ver"])).rejects.toThrow(/could not start|stopped/);
    await tool.close();
  });

  test("a program that stops at once fails the next command", async () => {
    const tool = new ExifTool("echo");
    await new Promise((done) => setTimeout(done, 200));
    await expect(tool.run(["-ver"])).rejects.toThrow(/stopped \(exit 0\)/);
  });

  test("one that stops starts again for the next command", async () => {
    const tool = new ExifTool();
    // exiftool told to stop mid-run: the command it was on fails, the next one runs.
    await expect(tool.run(["-stay_open", "False"])).rejects.toThrow(/stopped \(exit 0\)/);
    expect(tool.stopped).toBe(true);
    expect((await tool.run(["-ver"])).out).toMatch(/^\d+\.\d+/);
    expect(tool.stopped).toBe(false);
    await tool.close();
  });

  test("a command that takes too long stops it, and the next starts it again", async () => {
    // A program that reads every command and never answers.
    const stuck = join(scratch(), "stuck");
    writeFileSync(stuck, "#!/bin/sh\nexec cat > /dev/null\n", { mode: 0o755 });
    const tool = new ExifTool(stuck, 150);
    await expect(tool.run(["-ver"])).rejects.toThrow(
      "exiftool took over 0s on one command, so it was stopped",
    );
    expect(tool.stopped).toBe(true);
    await expect(tool.run(["-ver"])).rejects.toThrow(/took over/);
    await tool.close();
  });

  test("several give a command to one still running before one that stopped", async () => {
    const tools = new ExifTools("exiftool", 2);
    await expect(tools.run(["-stay_open", "False"])).rejects.toThrow(/stopped/);
    expect(tools.stopped).toBe(true);
    expect((await tools.run(["-ver"])).out).toMatch(/^\d+\.\d+/);
    // The second answered: the first is still stopped until it is needed.
    expect(tools.stopped).toBe(true);
    await tools.close();
    expect(new ExifTools("true", Number.NaN).lanes).toBe(1);
  });

  test("a program that stops fails the command it was on", async () => {
    const tool = new ExifTool("false");
    await expect(tool.run(["-ver"])).rejects.toThrow(/stopped \(exit 1\)/);
  });
});
