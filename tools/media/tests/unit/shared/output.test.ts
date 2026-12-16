// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// How commands print: lines, the summary, JSON, errors and progress bars.
import { describe, expect, test } from "vitest";
import { count, Output, type Sink } from "../../../src/shared/output.ts";

/** A sink that keeps what it is given. */
export const sink = (isTTY = false, columns?: number): Sink & { text: string } => {
  const s = {
    text: "",
    isTTY,
    ...(columns ? { columns } : {}),
    write(t: string) {
      s.text += t;
      return true;
    },
  };
  return s;
};

describe("output", { tags: ["sanity"] }, () => {
  test("plain: lines and the summary; JSON: only the result; quiet: only the summary", () => {
    for (const [mode, expected] of [
      [{ json: false, quiet: false }, "detail\nsummary\n"],
      [{ json: true, quiet: false }, '{\n  "a": 1\n}\n'],
      [{ json: false, quiet: true }, "summary\n"],
    ] as const) {
      const out = sink();
      const err = sink();
      const o = new Output(mode, out, err);
      o.line("detail");
      o.summary("summary");
      o.result({ a: 1 });
      o.error("oops");
      expect(out.text).toBe(expected);
      expect(err.text).toBe("oops\n");
    }
    const out = sink();
    new Output({ json: false, quiet: false }, out).line();
    expect(out.text).toBe("\n");
  });

  test("a progress bar on a terminal, naming the file, and none otherwise", () => {
    const err = sink(true, 50);
    const p = new Output({ json: false, quiet: false }, sink(), err).progress(2, "writing");
    p.tick("a/very/long/path/to/some/photo/IMG_0001.jpg");
    p.tick("b.jpg");
    p.done();
    expect(err.text).toContain("[############------------] 1/2 writing …");
    expect(err.text).toContain("[########################] 2/2 writing b.jpg");
    expect(err.text.endsWith("\r\u001B[2K")).toBe(true);
    const wide = sink(true);
    new Output({ json: false, quiet: false }, sink(), wide).progress(1, "x").tick("a");
    expect(wide.text).toContain("1/1 x a");
    for (const [tty, mode, total] of [
      [false, { json: false, quiet: false }, 2],
      [true, { json: true, quiet: false }, 2],
      [true, { json: false, quiet: false }, 0],
    ] as const) {
      const e = sink(tty);
      const q = new Output(mode, sink(), e).progress(total, "x");
      q.tick("a");
      q.done();
      expect(e.text).toBe("");
    }
  });

  test("counts", () => {
    expect(count(1, "file")).toBe("1 file");
    expect(count(2, "file")).toBe("2 files");
    expect(count(0, "copy", "copies")).toBe("0 copies");
  });
});
