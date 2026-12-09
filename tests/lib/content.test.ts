// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { parse, stringify } from "yaml";
import { content } from "../../src/lib/content";
import { readContent } from "../../src/lib/content/files";
import { ContentError } from "../../src/lib/content/load";

const copies: string[] = [];
afterEach(() => {
  for (const dir of copies.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A copy of content/ with one file changed, read the way the site reads it. */
const readWith = (file: string, change: (data: unknown) => unknown): (() => unknown) => {
  const root = mkdtempSync(join(tmpdir(), "content-"));
  copies.push(root);
  cpSync("content", root, { recursive: true });
  const path = join(root, file);
  writeFileSync(path, stringify(change(parse(readFileSync(path, "utf8")))));
  return () => readContent(root);
};

/** The ContentError a read throws. */
const errorOf = (read: () => unknown): ContentError => {
  try {
    read();
  } catch (error) {
    if (error instanceof ContentError) return error;
    throw error;
  }
  throw new Error("expected a ContentError");
};

/** A record with some fields changed. */
const changed =
  (fields: Record<string, unknown>) =>
  (data: unknown): unknown =>
    Object.assign({}, data, fields);

describe("content @smoke", () => {
  test("the content as committed loads", () => {
    expect(content.software.length).toBeGreaterThan(0);
    expect(content.studio.length).toBeGreaterThan(0);
  });

  test("records come in their order, not in file-name order", () => {
    expect(content.roles.map((r) => r.order)).toEqual(content.roles.map((_, i) => i + 1));
    expect(content.roles[0]?.id).toBe("red-hat");
  });

  test("a record missing a required field fails and names the file and key", () => {
    const error = errorOf(readWith("software/llm-compressor.yaml", changed({ desc: undefined })));
    expect(error.file).toMatch(/software\/llm-compressor\.yaml$/);
    expect(error.message).toMatch(/desc/);
  });

  test("a label that labels.yaml does not list fails", () => {
    const error = errorOf(
      readWith("talks/genai-at-scale.yaml", changed({ tags: ["keynote-ish"] })),
    );
    expect(error.message).toMatch(/tags/);
  });

  test("a work that names a photo media.yaml does not list fails", () => {
    const error = errorOf(
      readWith("studio/antarctica-2024.yaml", changed({ photos: ["missing-photo"] })),
    );
    expect(error.message).toMatch(/missing-photo/);
  });

  test("a file named differently from its record's id fails", () => {
    const error = errorOf(readWith("research/fp4-iclr-2026.yaml", changed({ id: "other-id" })));
    expect(error.message).toMatch(/name the file after it/);
  });

  test("two records with one order fail", () => {
    const error = errorOf(readWith("roles/neural-magic.yaml", changed({ order: 1 })));
    expect(error.message).toMatch(/both have order 1/);
  });

  test("a post without a url or slug fails", () => {
    const error = errorOf(
      readWith("posts.yaml", (d) => [
        Object.assign({}, (d as unknown[])[0], { url: undefined }),
        ...(d as unknown[]).slice(1),
      ]),
    );
    expect(error.file).toMatch(/posts\.yaml/);
  });
});
