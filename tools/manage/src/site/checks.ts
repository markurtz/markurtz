// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The checks the panel runs on a page after each write, as the site's build would: its kind's
 * schema (labels from site.yaml), the format's checks against its pictures (covers, rows and rules
 * that name pictures, tags, places or cameras its record lacks), pointers to pages that don't exist
 * (links in its words, hand-picked cards, a role's `built`, the recipes a recipe.cook uses), and no GPS position or serial number
 * in its files. A failing check blocks Publish. Held marks (⟦a guess⟧, [confirm]) only warn.
 *
 * Each check is put on the panel's row it is about: a body row by its place in the body, facts on
 * Facts, the pictures' checks on Pictures, the rest on Details.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { parse } from "yaml";
import { pageIssues } from "@markurtz/content/checks";
import { addressOf, kindAt, kindSchema } from "@markurtz/content/kinds";
import { readPage } from "@markurtz/content/short";
import { type MediaRecord, RECORD_NAME } from "@markurtz/media-contract/records";
import { gearKey } from "@markurtz/media-contract/gear";
import { labelChecks } from "../catalog/labels.ts";
import { toolkitNamesIn } from "../catalog/gear.ts";
import { isRecord } from "@markurtz/content/guards";

/** A check that fails on a page, or a held mark that warns: the panel's row it marks and why. */
export interface Failed {
  readonly row: string;
  readonly message: string;
  /** Only a warning: a held mark. Publish goes ahead. */
  readonly warn?: true;
  /** A fact New left to confirm: the page's fields show it, to fill in or as a guess. */
  readonly fill?: true;
}

/** A key that holds a GPS position or a serial number, as the site's own check finds one. */
export const PRIVATE_KEY = /^(?:gps\w*|lat(?:itude)?|lon(?:gitude)?|lng|\w*serial\w*)$/i;

/** The first key, at any depth of a parsed file, that holds a GPS position or a serial number. */
export const privateKeyIn = (value: unknown): string | undefined => {
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = privateKeyIn(v);
      if (found) return found;
    }
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  for (const [key, v] of Object.entries(value)) {
    if (PRIVATE_KEY.test(key)) return key;
    const found = privateKeyIn(v);
    if (found) return found;
  }
  return undefined;
};

/** A held mark, as the release finds one: a guess, a fact to confirm, a `tbd:` or a guessed flag. */
export const HELD = /⟦[^⟧\n]*⟧|\[confirm[^\]\n]*\]|^\s*tbd:|^\s*guessed:\s*true\b/gm;

/** The files a page's steps are written in, beside its page.yaml: a recipe's and a guide's. */
const STEPS = ["recipe.cook", "guide.cook"];

/** Whether a page folder's own file or its steps hold a mark still to confirm. */
export const holdsMark = (dir: string): boolean =>
  ["page.yaml", ...STEPS].some((name) => {
    const file = join(dir, name);
    return existsSync(file) && new RegExp(HELD.source, "m").test(readFileSync(file, "utf8"));
  });

/** The panel's row a place in page.yaml is about. */
export const rowAt = (path: readonly (string | number)[]): string => {
  const [top, n] = path;
  if (top === "body" && typeof n === "number") return `body.${n}`;
  if (top === "facts") return "facts";
  return "details";
};

/** A place in page.yaml as a message names it: `body.3.text`, or `page` for the whole file. */
const named = (path: readonly (string | number)[]): string => path.join(".") || "page";

/** An address without slashes at either end. */
const bare = (address: string): string => address.replace(/^\/+|\/+$/g, "");

/**
 * Whether a site path is a page the site has, as far as the content can tell: a page folder's
 * address or folder, or a picture's own page under it. A path under a part of the site no page folder holds
 * (a feed, the search) isn't the content's to check, and passes.
 */
export const pageCheck =
  (folders: readonly string[]) =>
  (path: string): boolean => {
    // A pick may name a page by its address or by its folder (a hosted post's keeps its month).
    const addresses = new Set(folders.flatMap((f) => [bare(addressOf(f)), bare(f)]));
    const at = bare(path.split(/[?#]/)[0] as string);
    if (addresses.has(at) || addresses.has(at.replace(/\/\d+$/, ""))) return true;
    const top = at.split("/")[0] as string;
    return top !== "" && ![...addresses].some((a) => a.split("/")[0] === top);
  };

/** Another recipe a recipe.cook uses, by its folder's name. */
const USES = /@\.\/([^\s{}]+)\{/g;

/** The addresses a body row or a fact points at by hand: picked cards, a role's built list. */
const pointersIn = (doc: Record<string, unknown>): { path: (string | number)[]; to: string }[] => {
  const out: { path: (string | number)[]; to: string }[] = [];
  const body = Array.isArray(doc["body"]) ? doc["body"] : [];
  body.forEach((row: unknown, n) => {
    if (!isRecord(row) || !Array.isArray(row["cards"])) return;
    for (const pick of row["cards"] as unknown[]) {
      const to =
        typeof pick === "string" ? pick : isRecord(pick) ? Object.keys(pick)[0] : undefined;
      if (to?.startsWith("/")) out.push({ path: ["body", n, "cards"], to });
    }
  });
  const facts = isRecord(doc["facts"]) ? doc["facts"] : {};
  for (const key of ["built", "related"])
    for (const to of Array.isArray(facts[key]) ? (facts[key] as unknown[]) : [])
      if (typeof to === "string" && to.startsWith("/")) out.push({ path: ["facts", key], to });
  return out;
};

/** The pictures a record has, as the format's checks know them. */
const itemsOf = (record: MediaRecord | undefined) =>
  (record?.files ?? []).map((f) => ({
    id: f.n,
    who: f.tags?.who,
    what: f.tags?.what,
    scene: f.tags?.scene,
    place: f.place,
    camera: f.camera,
  }));

/**
 * Every check that fails on a page folder, and every held mark in its words.
 *
 * @param content The content folder.
 * @param folder The page's folder in it (`` for Home).
 * @param folders Every page folder, for the pointer checks.
 */
export const checksOf = (content: string, folder: string, folders: readonly string[]): Failed[] => {
  const dir = join(content, folder);
  const file = join(dir, "page.yaml");
  if (!existsSync(file)) return [];
  const text = readFileSync(file, "utf8");
  const out: Failed[] = [];
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    return [{ row: "details", message: (error as Error).message.split("\n")[0] as string }];
  }
  const doc = isRecord(raw) ? raw : {};
  const recordFile = join(dir, RECORD_NAME);
  const recordText = existsSync(recordFile) ? readFileSync(recordFile, "utf8") : undefined;
  let record: MediaRecord | undefined;
  try {
    record = recordText === undefined ? undefined : (parse(recordText) as MediaRecord);
  } catch (error) {
    out.push({
      row: "pictures",
      message: `media.yaml: ${(error as Error).message.split("\n")[0]}`,
    });
  }

  // No GPS position or serial number in either file.
  const secret = privateKeyIn(raw);
  if (secret) out.push({ row: "details", message: `page.yaml holds ${secret}: take it out` });
  const hidden = privateKeyIn(record);
  if (hidden) out.push({ row: "pictures", message: `media.yaml holds ${hidden}: take it out` });

  const kind = kindAt(folder, isRecord(doc["facts"]) ? doc["facts"] : {});
  if (kind) {
    const read = readPage(raw, kind.shape);
    for (const i of read.issues)
      out.push({ row: rowAt(i.path), message: `${named(i.path)}: ${i.message}` });
    const checked = kindSchema(kind, labelChecks()).safeParse(read.page);
    if (!checked.success)
      for (const i of checked.error.issues) {
        const keys = i.code === "unrecognized_keys" ? i.keys : [undefined];
        for (const key of keys) {
          const at = read.where(key === undefined ? i.path : [...i.path, key]);
          const message = key === undefined ? i.message : `"${key}" is not one of its keys`;
          out.push({ row: rowAt(at), message: `${named(at)}: ${message}` });
        }
      }
    // The format's checks read the model the schema passed.
    if (checked.success) {
      const model = checked.data as unknown as Parameters<typeof pageIssues>[0];
      for (const issue of pageIssues(model, {
        items: itemsOf(record),
        pageExists: pageCheck(folders),
      })) {
        const [, what, id] = /^(section|block) "([^"]*)"/.exec(issue) ?? [];
        const list: readonly { readonly id: string }[] =
          what === "section" ? model.sections : model.blocks;
        const n = list.findIndex((s) => s.id === id);
        const at =
          n >= 0
            ? read.where([what === "section" ? "sections" : "blocks", n])
            : issue.startsWith("intro")
              ? read.where(["intro"])
              : [];
        out.push({ row: issue.startsWith("top.covers") ? "pictures" : rowAt(at), message: issue });
      }
    }
  }

  // Its gear by Toolkit's names, as the site reads them: a name Toolkit lacks stops its page.
  const facts = isRecord(doc["facts"]) ? doc["facts"] : {};
  if (Array.isArray(facts["gear"]) && folder !== "toolkit") {
    const known = new Map(toolkitNamesIn(content));
    if (known.size)
      for (const [i, name] of facts["gear"].entries())
        if (typeof name === "string" && !known.has(gearKey(name)))
          out.push({
            row: rowAt(["facts", "gear", i]),
            message: `gear: "${name}" isn't in Toolkit; use its name there`,
          });
  }

  const exists = pageCheck(folders);
  for (const p of pointersIn(doc))
    if (!exists(p.to))
      out.push({ row: rowAt(p.path), message: `${named(p.path)}: ${p.to} is no page of the site` });

  // The recipes its steps use (`@./slug{}`) are its neighbors, as the site's build reads them.
  const cook = join(dir, "recipe.cook");
  if (existsSync(cook)) {
    const body = Array.isArray(doc["body"]) ? (doc["body"] as unknown[]) : [];
    const n = body.findIndex((r) => isRecord(r) && "cook" in r);
    const row = n >= 0 ? rowAt(["body", n]) : "details";
    const known = new Set(folders);
    const uses = new Set(
      Array.from(readFileSync(cook, "utf8").matchAll(USES), (m) => m[1] as string),
    );
    for (const slug of uses)
      if (!known.has(posix.join(posix.dirname(folder), slug)))
        out.push({ row, message: `recipe.cook: @./${slug} is no recipe beside this one` });
  }

  // A mark left in its Cooklang file is held too: New leaves the steps of a recipe to confirm.
  for (const name of STEPS) {
    const steps = join(dir, name);
    if (!existsSync(steps)) continue;
    readFileSync(steps, "utf8")
      .split("\n")
      .forEach((line, i) => {
        for (const m of line.matchAll(HELD))
          out.push({
            row: "details",
            message: `${name} line ${i + 1}: ${m[0].trim()} is held`,
            warn: true,
          });
      });
  }

  // A fact New left to confirm reads in words: the field shows it to fill in, or as a guess.
  text.split("\n").forEach((line, i) => {
    for (const m of line.matchAll(HELD)) {
      const confirm = /^\[confirm the ([^\]]+)\]$/u.exec(m[0].trim());
      const what = confirm?.[1] ?? "";
      const guess = line.slice(0, m.index).includes("#");
      const message = confirm
        ? `${what.charAt(0).toUpperCase()}${what.slice(1)} is ${guess ? "still a guess" : "still to fill in"}`
        : `line ${i + 1}: ${m[0].trim()} is held`;
      out.push({
        row: "details",
        message,
        warn: true,
        ...(confirm ? { fill: true as const } : {}),
      });
    }
  });
  return out;
};
