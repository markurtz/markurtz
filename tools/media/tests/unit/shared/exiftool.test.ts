// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The long-running exiftool: commands in turn, answers and errors, and stopping.
import { describe, expect, test } from "vitest";
import { argLine, ExifTool } from "../../../src/shared/exiftool.ts";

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

  test("a program that stops fails the command it was on", async () => {
    const tool = new ExifTool("false");
    await expect(tool.run(["-ver"])).rejects.toThrow(/stopped \(exit 1\)/);
  });
});
