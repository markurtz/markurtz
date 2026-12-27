// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The long-running exiftool: commands in turn, answers and errors, and stopping.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { ExifTool, ExifTools } from "../../../src/shared/exiftool.ts";
import { picture, scratch } from "../../helpers/media.ts";

describe("exiftool", { tags: ["sanity"] }, () => {
  test("a value arrives as it was given, line breaks, backslashes, spaces and all", async () => {
    const dir = scratch();
    const tool = new ExifTool();
    for (const words of ["Harbor", "a\nb\\c\rd", "Harbor "]) {
      // oxlint-disable-next-line no-await-in-loop -- one command at a time, in turn
      const file = await picture(dir, `${words.length}-${words.trim().length}.jpg`);
      // oxlint-disable-next-line no-await-in-loop -- one command at a time, in turn
      await tool.run(["-overwrite_original", `-XMP-dc:Title=${words}`, file]);
      // oxlint-disable-next-line no-await-in-loop -- one command at a time, in turn
      expect(await tool.json(["-XMP-dc:Title", file])).toMatchObject([{ Title: words }]);
    }
    await tool.close();
  });

  test("a file whose name an argument file would trim, or take for a comment, is still read", async () => {
    const dir = scratch();
    const names = ["#photo.jpg", " a.jpg", "b.jpg "];
    for (const name of names) writeFileSync(join(dir, name), "x");
    // Names as a program in this folder gives them: the odd character first or last.
    const program = join(dir, "here");
    writeFileSync(program, `#!/bin/sh\ncd "$(dirname "$0")" && exec exiftool "$@"\n`, {
      mode: 0o755,
    });
    const tool = new ExifTool(program);
    const rows = await tool.json<{ SourceFile: string }>(["-FileSize", ...names]);
    expect(rows.map((r) => r.SourceFile)).toEqual(names);
    await tool.close();
  });

  test("text that looks like an end mark, or an argument that reshapes the command, ends nothing early", async () => {
    const tool = new ExifTool();
    // The old marks were {ready1}, {ready2}: printed by a command, they are only its words.
    const said = await tool.run(["-echo", "{ready1}", "-echo", "{ready2}", "-ver"]);
    expect(said.out).toContain("{ready1}\n{ready2}\n");
    expect(said.out).toMatch(/\d+\.\d+/);
    expect((await tool.run(["-ver"])).out).toMatch(/^\d+\.\d+/);
    for (const arg of ["-common_args", "-@/tmp/args", "-@", "-execute", "-stay_open"])
      // oxlint-disable-next-line no-await-in-loop -- one command at a time, in turn
      await expect(tool.run([arg, "-ver"])).rejects.toThrow(
        `exiftool can't be given "${arg}" here`,
      );
    await tool.close();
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
    // Stops at its first start only (mkdir succeeds once), then is exiftool.
    const once = join(scratch(), "once");
    writeFileSync(
      once,
      `#!/bin/sh\nif mkdir "$0.d" 2>/dev/null; then exit 3; fi\nexec exiftool "$@"\n`,
      {
        mode: 0o755,
      },
    );
    const tool = new ExifTool(once);
    await expect(tool.run(["-ver"])).rejects.toThrow(/stopped \(exit 3\)/);
    expect(tool.stopped).toBe(true);
    expect((await tool.run(["-ver"])).out).toMatch(/^\d+\.\d+/);
    expect(tool.stopped).toBe(false);
    await tool.close();
  });

  test("arguments that would break a command's end are refused before it is sent", async () => {
    const tool = new ExifTool();
    for (const bad of ["--", "-stay_open", "-execute2", "-@", "-EXECUTE"]) {
      // oxlint-disable-next-line no-await-in-loop -- refused before anything is sent
      await expect(tool.run(["-ver", bad])).rejects.toThrow(
        `exiftool can't be given "${bad}" here`,
      );
    }
    // The same words as a tag's value are fine.
    expect((await tool.run(["-ver", "-Title=--"])).out).toMatch(/^\d+\.\d+/);
    await tool.close();
  });

  test("close lets commands given before it run, and refuses later ones", async () => {
    const tool = new ExifTool();
    const queued = [tool.run(["-ver"]), tool.run(["-ver"])];
    const closing = tool.close();
    const answers = await Promise.all(queued);
    expect(answers.every((a) => /^\d+\.\d+/.test(a.out))).toBe(true);
    await closing;
    await expect(tool.run(["-ver"])).rejects.toThrow(/exiftool stopped/);
  });

  test("closed while waiting behind one that stopped it, a command is not started again", async () => {
    const stops = join(scratch(), "stops");
    writeFileSync(stops, "#!/bin/sh\nread line\nexit 4\n", { mode: 0o755 });
    const tool = new ExifTool(stops);
    const first = tool.run(["-ver"]);
    const second = tool.run(["-ver"]);
    const closing = tool.close();
    await expect(first).rejects.toThrow(/stopped \(exit 4\)/);
    await expect(second).rejects.toThrow(/stopped \(exit 4\)/);
    await closing;
  });

  test("a command that takes too long stops it, and the next starts it again", async () => {
    // A program that reads every command and never answers; something it left running still
    // prints after it is stopped, which must not reach the next command.
    const stuck = join(scratch(), "stuck");
    writeFileSync(
      stuck,
      "#!/bin/sh\n(sleep 0.2; echo late; echo late >&2) &\nexec cat > /dev/null\n",
      { mode: 0o755 },
    );
    const tool = new ExifTool(stuck, 150);
    await expect(tool.run(["-ver"])).rejects.toThrow(
      "exiftool took over 0s on one command, so it was stopped",
    );
    expect(tool.stopped).toBe(true);
    await expect(tool.run(["-ver"])).rejects.toThrow(/took over/);
    await tool.close();
  });

  test("several give a command to one still running before one that stopped", async () => {
    // One of the two stops at its first start; which one is up to the race.
    const once = join(scratch(), "once");
    writeFileSync(
      once,
      `#!/bin/sh\nif mkdir "$0.d" 2>/dev/null; then exit 3; fi\nexec exiftool "$@"\n`,
      {
        mode: 0o755,
      },
    );
    const tools = new ExifTools(once, 2);
    const lanes = [tools as ExifTool, ...(tools as unknown as { more: ExifTool[] }).more];
    // Why each stopped one did, so a run where both stop says what ended the second.
    const ends = (): string[] =>
      lanes.flatMap((l) => (l as unknown as { ended?: Error }).ended?.message ?? []);
    // Starting exiftool can take seconds on a busy CI runner.
    await expect.poll(ends, { timeout: 10_000 }).toEqual(["exiftool stopped (exit 3)"]);
    expect((await tools.run(["-ver"])).out).toMatch(/^\d+\.\d+/);
    expect((await tools.run(["-ver"])).out).toMatch(/^\d+\.\d+/);
    // Both answered by the running one: the stopped one waits until it is needed.
    expect(lanes.filter((l) => l.stopped).length).toBe(1);
    await tools.close();
    expect(new ExifTools("true", Number.NaN).lanes).toBe(1);
  });

  test("a program that stops fails the command it was on", async () => {
    const tool = new ExifTool("false");
    await expect(tool.run(["-ver"])).rejects.toThrow(/stopped \(exit 1\)/);
  });
});
