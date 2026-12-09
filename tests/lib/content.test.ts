// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse, stringify } from "yaml";
import { ContentError, loadContent, type ContentFile } from "../../src/lib/content/load";
import { content } from "../../src/lib/content";

const real = (name: ContentFile): string => readFileSync(`content/${name}.yaml`, "utf8");

/** Loads the real content with one file changed. */
const loadWith = (name: ContentFile, change: (data: unknown) => unknown): (() => unknown) => {
  const changed = stringify(change(parse(real(name))));
  return () => loadContent((n) => (n === name ? changed : real(n)));
};

/** The ContentError a load throws. */
/** The records with the first one's fields changed. */
const withFirst = (data: unknown, change: Record<string, unknown>): unknown => {
  const [first, ...rest] = data as Record<string, unknown>[];
  return [Object.assign({}, first, change), ...rest];
};

const errorOf = (load: () => unknown): ContentError => {
  try {
    load();
  } catch (error) {
    if (error instanceof ContentError) return error;
    throw error;
  }
  throw new Error("expected a ContentError");
};

describe("content @smoke", () => {
  test("the content as committed loads", () => {
    expect(content.software.length).toBeGreaterThan(0);
    expect(content.studio.length).toBeGreaterThan(0);
  });

  test("a record missing a required field fails and names the record (N-151)", () => {
    const error = errorOf(loadWith("software", (d) => withFirst(d, { desc: undefined })));
    expect(error.file).toBe("content/software.yaml");
    expect(error.message).toMatch(/record 1 \(llm-compressor\)\.desc/);
  });

  test("a label that labels.yaml does not list fails (N-128)", () => {
    const error = errorOf(loadWith("talks", (d) => withFirst(d, { tags: ["keynote-ish"] })));
    expect(error.file).toBe("content/talks.yaml");
    expect(error.message).toMatch(/tags/);
  });

  test("a work that names a photo media.yaml does not list fails", () => {
    const error = errorOf(loadWith("studio", (d) => withFirst(d, { photos: ["missing-photo"] })));
    expect(error.message).toMatch(/missing-photo/);
  });

  test("two records with one id fail", () => {
    const error = errorOf(loadWith("research", (d) => [...(d as unknown[]), (d as unknown[])[0]]));
    expect(error.message).toMatch(/used twice/);
  });

  test("broken YAML names the file", () => {
    expect(() => loadContent((n) => (n === "site" ? "name: [" : real(n)))).toThrow(
      /content\/site\.yaml/,
    );
  });
});
