// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every YAML file the tool writes is laid out as the repo's YAML formatter, yamlfmt, lays it out.
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  formatYaml,
  formatYamlAsync,
  writeWhole,
  writeYaml,
  writeYamlAsync,
} from "../../../src/shared/yaml.ts";
import { scratch } from "../../helpers/media.ts";

const LONG = `title: X
tags: [aaaaaaaaaa, bbbbbbbbbbbbb, cccccccccccccc, dddddddddddddd, eeeeeeeeeeeeeee, ffffffffffffff, gggggggggggg]
facts: {a: 1}
`;

describe("formatYaml", { tags: ["smoke"] }, () => {
  test("keeps a long flow list on one line and a flow map tight, as yamlfmt does", () => {
    expect(formatYaml("page.yaml", LONG)).toBe(LONG);
    expect(formatYaml("page.yaml", "a: { b: 1 }\nc:\n    - d\n")).toBe("a: {b: 1}\nc:\n  - d\n");
  });

  test("leaves a file already in the formatter's layout as it is, comments and all", () => {
    const text = "# a page\ntitle: X # its name\ntags: [a, b]\nbody:\n  - text: |-\n      Words.\n";
    expect(formatYaml("page.yaml", text)).toBe(text);
  });

  test("leaves every content file as it is, so a save changes only what it edits", () => {
    const content = resolve(import.meta.dirname, "../../../../../apps/web/src/content");
    const files = readdirSync(content, { recursive: true, encoding: "utf8" }).filter((f) =>
      /\.ya?ml$/.test(f),
    );
    expect(files.length).toBeGreaterThan(100);
    const changed = files.filter((f) => {
      const text = readFileSync(join(content, f), "utf8");
      return formatYaml(f, text) !== text;
    });
    expect(changed).toEqual([]);
  });

  test("refuses YAML that doesn't parse, a formatter that isn't there, and one too slow", () => {
    expect(() => formatYaml("page.yaml", "a: [b\n")).toThrow(/couldn't format page.yaml: yaml:/);
    // A wait long enough that a loaded machine starting a program never reads as slow.
    expect(() => formatYaml("page.yaml", "a: 1\n", 10_000, "no-such-yamlfmt")).toThrow(
      "couldn't format page.yaml: no-such-yamlfmt isn't installed; run mise install",
    );
    expect(() => formatYaml("page.yaml", "a: 1\n", 10_000, "false")).toThrow(
      "couldn't format page.yaml: false stopped with 1",
    );
    const slow = join(scratch(), "slow");
    writeFileSync(slow, "#!/bin/sh\nsleep 5\n");
    chmodSync(slow, 0o755);
    expect(() => formatYaml("page.yaml", "a: 1\n", 50, slow)).toThrow(
      "formatting page.yaml took over 50 ms",
    );
  });
});

describe("formatYaml with a long file", { tags: ["sanity"] }, () => {
  test("lays out a file past a megabyte; one past what it may give back is refused, saying why", () => {
    const big = `list:\n${"  - aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n".repeat(40_000)}`;
    expect(big.length).toBeGreaterThan(2 * 1024 * 1024);
    expect(formatYaml("media.yaml", big)).toBe(big);
    // A formatter that never stops talking: its words past the bound are refused, not cut.
    // One that stops at once, unread input and all, still gives its own reason, every time.
    const quitter = join(scratch(), "quitter");
    writeFileSync(quitter, "#!/bin/sh\necho 'bad flag -conf' >&2\nexit 3\n");
    chmodSync(quitter, 0o755);
    const unread = `a: "${"x".repeat(256 * 1024)}"\n`;
    for (let i = 0; i < 5; i += 1)
      expect(() => formatYaml("media.yaml", unread, 10_000, quitter)).toThrow(
        "couldn't format media.yaml: bad flag -conf",
      );
    // One killed partway has printed only part of the file: none of it is taken.
    const killed = join(scratch(), "killed");
    writeFileSync(killed, "#!/bin/sh\nprintf partial\nkill -9 $$\n");
    chmodSync(killed, 0o755);
    for (const input of ["a: 1\n", unread])
      expect(() => formatYaml("page.yaml", input, 10_000, killed)).toThrow(
        "couldn't format page.yaml: killed was stopped by SIGKILL",
      );
    // One that ends well but left its input unread is refused too.
    const deaf = join(scratch(), "deaf");
    writeFileSync(deaf, "#!/bin/sh\nprintf 'a: 1'\n");
    chmodSync(deaf, 0o755);
    expect(() => formatYaml("page.yaml", unread, 10_000, deaf)).toThrow(
      "couldn't format page.yaml: it stopped before the end of the file",
    );
    const talker = join(scratch(), "talker");
    writeFileSync(talker, "#!/bin/sh\nexec yes\n");
    chmodSync(talker, 0o755);
    expect(() => formatYaml("media.yaml", "a: 1\n", 10_000, talker)).toThrow(
      "couldn't format media.yaml: talker printed too much",
    );
  });
});

describe("writeWhole", { tags: ["smoke"] }, () => {
  test("writes text or bytes whole, into a folder it makes, and leaves nothing beside it", () => {
    const dir = scratch();
    const file = join(dir, "new/media.yaml");
    writeWhole(file, "a: 1\n");
    writeWhole(file, "a: 2\n");
    expect(readFileSync(file, "utf8")).toBe("a: 2\n");
    writeWhole(join(dir, "new/b.bin"), new Uint8Array([1, 2, 3]));
    expect([...readFileSync(join(dir, "new/b.bin"))]).toEqual([1, 2, 3]);
    expect(readdirSync(join(dir, "new")).toSorted()).toEqual(["b.bin", "media.yaml"]);
  });

  test("a write that can't be moved into place takes its own file away and says why", () => {
    const dir = scratch();
    // A folder where the file would go: the move fails.
    mkdirSync(join(dir, "page.yaml"));
    expect(() => writeWhole(join(dir, "page.yaml"), "a: 1\n")).toThrow(/EISDIR|directory/);
    expect(readdirSync(dir)).toEqual(["page.yaml"]);
  });
});

describe("writeYaml", { tags: ["smoke"] }, () => {
  test("writes the formatted text and gives it back", () => {
    const file = join(scratch(), "page.yaml");
    const out = writeYaml(file, "facts: { a: 1 }\n");
    expect(readFileSync(file, "utf8")).toBe(out);
    expect(out).toBe("facts: {a: 1}\n");
  });
});

describe("formatYamlAsync", { tags: ["smoke"] }, () => {
  test("lays out text as formatYaml does, and refuses what it refuses, saying why", async () => {
    expect(await formatYamlAsync("page.yaml", LONG)).toBe(LONG);
    expect(await formatYamlAsync("page.yaml", "a: { b: 1 }\nc:\n    - d\n")).toBe(
      "a: {b: 1}\nc:\n  - d\n",
    );
    await expect(formatYamlAsync("page.yaml", "a: [b\n")).rejects.toThrow(
      /couldn't format page.yaml: yaml:/,
    );
    await expect(formatYamlAsync("page.yaml", "a: 1\n", 10_000, "no-such-yamlfmt")).rejects.toThrow(
      "couldn't format page.yaml: no-such-yamlfmt isn't installed; run mise install",
    );
    // A formatter that can't be started for another reason fails at once, not after the wait.
    const locked = join(scratch(), "locked");
    writeFileSync(locked, "#!/bin/sh\n", { mode: 0o644 });
    const began = Date.now();
    await expect(formatYamlAsync("page.yaml", "a: 1\n", 10_000, locked)).rejects.toThrow(
      "couldn't format page.yaml",
    );
    expect(Date.now() - began).toBeLessThan(5000);
    await expect(formatYamlAsync("page.yaml", "a: 1\n", 10_000, "false")).rejects.toThrow(
      "couldn't format page.yaml: false stopped with 1",
    );
    const slow = join(scratch(), "slow");
    writeFileSync(slow, "#!/bin/sh\nsleep 5\n");
    chmodSync(slow, 0o755);
    await expect(formatYamlAsync("page.yaml", "a: 1\n", 50, slow)).rejects.toThrow(
      "formatting page.yaml took over 50 ms",
    );
  });

  test("keeps the server answering while it formats a big file", async () => {
    const big = `list:\n${"  - aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n".repeat(40_000)}`;
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
    }, 1);
    try {
      expect(await formatYamlAsync("media.yaml", big)).toBe(big);
    } finally {
      clearInterval(timer);
    }
    // The event loop ran while yamlfmt worked: a blocking run would leave none.
    expect(ticks).toBeGreaterThan(0);
  });
});

describe("formatYamlAsync with a formatter that misbehaves", { tags: ["sanity"] }, () => {
  test("one that quits, is killed, leaves input unread or never stops is refused", async () => {
    const unread = `a: "${"x".repeat(256 * 1024)}"\n`;
    const quitter = join(scratch(), "quitter");
    writeFileSync(quitter, "#!/bin/sh\necho 'bad flag -conf' >&2\nexit 3\n");
    chmodSync(quitter, 0o755);
    await expect(formatYamlAsync("media.yaml", unread, 10_000, quitter)).rejects.toThrow(
      "couldn't format media.yaml: bad flag -conf",
    );
    const killed = join(scratch(), "killed");
    writeFileSync(killed, "#!/bin/sh\nprintf partial\nkill -9 $$\n");
    chmodSync(killed, 0o755);
    await expect(formatYamlAsync("page.yaml", "a: 1\n", 10_000, killed)).rejects.toThrow(
      "couldn't format page.yaml: killed was stopped by SIGKILL",
    );
    const deaf = join(scratch(), "deaf");
    writeFileSync(deaf, "#!/bin/sh\nprintf 'a: 1'\n");
    chmodSync(deaf, 0o755);
    await expect(formatYamlAsync("page.yaml", unread, 10_000, deaf)).rejects.toThrow(
      "couldn't format page.yaml: it stopped before the end of the file",
    );
    const talker = join(scratch(), "talker");
    writeFileSync(talker, "#!/bin/sh\nexec yes\n");
    chmodSync(talker, 0o755);
    await expect(formatYamlAsync("media.yaml", "a: 1\n", 10_000, talker)).rejects.toThrow(
      "couldn't format media.yaml: talker printed too much",
    );
  });
});

describe("writeYamlAsync", { tags: ["smoke"] }, () => {
  test("writes the formatted text and gives it back", async () => {
    const file = join(scratch(), "page.yaml");
    const out = await writeYamlAsync(file, "facts: { a: 1 }\n");
    expect(readFileSync(file, "utf8")).toBe(out);
    expect(out).toBe("facts: {a: 1}\n");
  });
});
