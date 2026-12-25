// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An entry's life: making one, copying it, moving it to a new slug, taking it away, and what uses
 * it. Every page that names another is found by one pointer map (`@markurtz/content/pointers`), so
 * Used by, Rename and Delete see the same places.
 *
 * A rename or a delete is planned first: the plan lists every change and carries a stamp of every
 * file it reads. Carrying it out plans again and goes ahead only when the stamp is the same, so
 * nothing is changed over a file that changed since the plan was shown. Each change is written
 * whole: every file is written beside its place first, then the folder moves or goes, then each
 * file takes its place.
 *
 * Only entries (a folder of a kind's folder, such as `lab/recipes/biscuits`) live and die here:
 * Home, the list pages and the plain pages are the site's own.
 *
 * @module
 */

import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  cpSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";
import { Document, isMap, isScalar, isSeq, parseDocument } from "yaml";
import { SLUG } from "@markurtz/media-contract/records";
import {
  addressOf,
  folderOf,
  kindAt,
  kindSchema,
  KINDS,
  labelsFrom,
  type Kind,
} from "@markurtz/content/kinds";
import {
  dropCook,
  dropLinks,
  moveCook,
  movedAddress,
  moveLinks,
  type Pointer,
  pointersIn,
} from "@markurtz/content/pointers";
import { readPage as readShort, SHARED_KEYS } from "@markurtz/content/short";
import { readSite, SITE_NAME, type Site, valuesOf } from "@markurtz/content/site";
import { z } from "zod";
import { keepLines } from "../catalog/items.ts";
import { albumFacts, type FolderFacts, slugOf } from "../catalog/new.ts";
import { InputError } from "../shared/job.ts";
import { formatYaml } from "../shared/yaml.ts";
import { confirmMark, markGuess, wordsOfKey } from "./fill.ts";
import {
  pageFileOf,
  pageFolders,
  type PageView,
  pathOf,
  picturesIn,
  readPage as readView,
  shownAt,
  StaleError,
  stampOf,
} from "./document.ts";

/** A change refused because a file changed since its plan was shown: the plan as it is now. */
export class PlanChangedError<T> extends StaleError {
  readonly plan: T;
  constructor(message: string, plan: T) {
    super(message);
    this.plan = plan;
  }
}

/** How the tool writes YAML: no line folded, flow lists with no inner spaces, empty left empty. */
const PRINT = { lineWidth: 0, flowCollectionPadding: false, nullStr: "" } as const;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Every page of the content folder, read once for one plan. */
interface Pages {
  readonly content: string;
  readonly folders: readonly string[];
  /** Each page's page.yaml as written, by folder. */
  readonly texts: ReadonlyMap<string, string>;
  /** Each page's page.yaml as YAML gives it, by folder. */
  readonly data: ReadonlyMap<string, unknown>;
  /** Each page's Cooklang files as written, by folder, then by name. */
  readonly cooks: ReadonlyMap<string, Readonly<Record<string, string>>>;
}

/** A page's file under the content folder, read. */
const read = (content: string, file: string): string => readFileSync(join(content, file), "utf8");

/** Every page of the content folder, with its Cooklang files. */
const readPages = (content: string): Pages => {
  const folders = pageFolders(content);
  const texts = new Map<string, string>();
  const data = new Map<string, unknown>();
  const cooks = new Map<string, Record<string, string>>();
  for (const folder of folders) {
    const text = read(content, pageFileOf(folder));
    texts.set(folder, text);
    data.set(folder, parseDocument(text).toJS());
    const at = join(content, folder);
    const cook = Object.fromEntries(
      readdirSync(at)
        .filter((f) => f.endsWith(".cook"))
        .toSorted()
        .map((f) => [f, readFileSync(join(at, f), "utf8")]),
    );
    if (Object.keys(cook).length > 0) cooks.set(folder, cook);
  }
  return { content, folders, texts, data, cooks };
};

/** A page's title, or its folder when it has none. */
const titleOf = (pages: Pages, folder: string): string => {
  const data = pages.data.get(folder);
  return isRecord(data) && typeof data["title"] === "string" ? data["title"] : folder || "Home";
};

/** A page's facts, as written. */
const factsOf = (data: unknown): Record<string, unknown> =>
  isRecord(data) && isRecord(data["facts"]) ? data["facts"] : {};

/** Every place in the content folder that names a page. */
const pointersTo = (pages: Pages, folder: string): Pointer[] =>
  pages.folders.flatMap((from) =>
    pointersIn(from, pages.data.get(from), pages.folders, pages.cooks.get(from)).filter(
      (p) => p.to === folder,
    ),
  );

/** A stamp of some files as they are now: their names and their words. */
const stampOfFiles = (content: string, files: readonly string[]): string => {
  const hash = createHash("sha256");
  for (const file of [...new Set(files)].toSorted()) {
    const at = join(content, file);
    hash.update(`${file}\0${existsSync(at) ? readFileSync(at, "utf8") : ""}\0`);
  }
  return hash.digest("hex").slice(0, 16);
};

/** The settings, for the kinds' label checks. */
const siteOf = (content: string): Site => readSite(parseDocument(read(content, SITE_NAME)).toJS());

// ── Entries ────────────────────────────────────────────────────────────────────────────────────

/** The kinds a folder of entries holds: its folder has a slug at its end. */
export const ENTRY_KINDS: readonly Kind[] = KINDS.filter((k) => k.folder.endsWith("/<slug>"));

/** The folder a kind's entries sit in: `lab/recipes`. */
const baseOf = (kind: Kind): string => kind.folder.replace(/\/<slug>$/, "");

/** A hosted post's folder keeps its month in front: `2023-03-<slug>`. */
const DATED = /^(\d{4}-\d{2})-(.+)$/;

/** An entry's own slug: its folder's name, a hosted post's without its month. */
const ownSlug = (folder: string): string => {
  const name = folder.slice(folder.lastIndexOf("/") + 1);
  return folder.startsWith("blog/posts/") ? (DATED.exec(name)?.[2] ?? name) : name;
};

/** What the panel knows of a page's life. */
export interface Life {
  readonly address: string;
  readonly folder: string;
  /** Its kind, for an entry; undefined for one of the site's own pages. */
  readonly kind: string | undefined;
  readonly slug: string | undefined;
  readonly draft: boolean;
  /** Why it can't move to a new slug; undefined when it can. */
  readonly fixed: string | undefined;
  /** The kinds a + New on this page makes: the kinds its cards rows list. */
  readonly makes: readonly string[];
  readonly usedBy: readonly Use[];
  /** Where each of the page's own pictures shows on the site, by its number. */
  readonly pictures: readonly PictureUse[];
}

/** One place a page's picture shows: a page's cover, an entry's card, or a run in a body. */
export interface PictureUse {
  /** The picture's number in the page's own media. */
  readonly n: number;
  /** The page it shows on, at its address on the site. */
  readonly address: string;
  readonly title: string;
  readonly as: "cover" | "card" | "body";
  /** For a run in a body, the section it is under, if any. */
  readonly where?: string;
}

/** One place that names a page. */
export interface Use {
  /** Which place it is, unique on the site: the page, the file and where in it. */
  readonly id: string;
  /** The page that names it, at its address on the site. */
  readonly address: string;
  readonly title: string;
  readonly form: Pointer["form"];
  /** Where on that page: its section, or the key. */
  readonly where: string;
}

/** The entry an address shows, among the pages. */
const entryAt = (
  pages: Pages,
  address: string,
): { folder: string; kind: Kind | undefined } | undefined => {
  const path = pathOf(address);
  const folder = path === undefined ? undefined : folderOf(path, pages.folders);
  if (folder === undefined) return undefined;
  const kind = kindAt(folder, factsOf(pages.data.get(folder)));
  return { folder, kind: kind && ENTRY_KINDS.includes(kind) ? kind : undefined };
};

/** An address's entry, or an error saying why it has none. */
const entryOf = (pages: Pages, address: string): { folder: string; kind: Kind } => {
  const at = entryAt(pages, address);
  if (!at) throw new InputError(`${address} is no page of the site`);
  if (!at.kind)
    throw new InputError(`${shownAt(at.folder)} is one of the site's own pages, not an entry`);
  return { folder: at.folder, kind: at.kind };
};

/** Why an entry can't move: its files on the host are under its address. */
const fixedOf = (content: string, folder: string): string | undefined =>
  (picturesIn(join(content, folder)) ?? 0) > 0
    ? "its files on the media host are under its address, so it keeps its slug"
    : undefined;

/** A pointer's id, unique on the site. */
const idOf = (p: Pointer): string => `${p.from}/${p.file}#${p.path.join(".")}:${p.written}`;

/** The uses of a page, as the panel lists them. */
/**
 * Where a page that names another is seen: its own address, or for an entry shown only as a card
 * (a role, a paper), its card on its list.
 */
const seenAt = (pages: Pages, folder: string): string => {
  const kind = kindAt(addressOf(folder));
  return kind && !kind.page && kind.folder.endsWith("/<slug>")
    ? `${shownAt(listOf(pages, folder))}#${ownSlug(folder)}`
    : shownAt(folder);
};

const usesOf = (pages: Pages, folder: string): Use[] =>
  pointersTo(pages, folder).map((p) => ({
    id: idOf(p),
    address: seenAt(pages, p.from),
    title: titleOf(pages, p.from),
    form: p.form,
    where: p.where,
  }));

/** The key a page's pictures go by from elsewhere: `home` for Home, else its folder. */
const pictureKeyOf = (folder: string): string => folder || "home";

/** Where each of a page's own pictures shows: covers, card pictures and runs, on any page. */
const picturesUsedOf = (pages: Pages, folder: string): PictureUse[] => {
  const key = pictureKeyOf(folder);
  return pages.folders.flatMap((from) => {
    const data = pages.data.get(from);
    if (!isRecord(data)) return [];
    // A number names a picture of the page's own; a key such as home/01 names any page's.
    const named = (v: unknown): number | undefined => {
      if (typeof v === "number") return from === folder ? v : undefined;
      const m = typeof v === "string" ? /^(.+)\/(\d+)$/.exec(v) : null;
      return m && m[1] === key ? Number(m[2]) : undefined;
    };
    const at = { address: shownAt(from), title: titleOf(pages, from) };
    const uses: PictureUse[] = [];
    const covers = Array.isArray(data["covers"]) ? data["covers"] : [];
    for (const c of covers) {
      const n = named(c);
      if (n !== undefined) uses.push({ n, ...at, as: "cover" });
    }
    const img = named(factsOf(data)["img"]);
    if (img !== undefined) uses.push({ n: img, ...at, as: "card" });
    let section: string | undefined;
    for (const row of Array.isArray(data["body"]) ? data["body"] : []) {
      if (!isRecord(row)) continue;
      if (typeof row["section"] === "string") section = row["section"];
      const run = Array.isArray(row["media"]) ? row["media"] : [];
      for (const m of run) {
        const n = named(m);
        if (n !== undefined)
          uses.push({ n, ...at, as: "body", ...(section && { where: section }) });
      }
    }
    return uses;
  });
};

/** What a page's life holds: its kind and slug, whether it is a draft, what names it. */
export const lifeOf = (content: string, address: string): Life => {
  const pages = readPages(content);
  const at = entryAt(pages, address);
  if (!at) throw new InputError(`${address} is no page of the site`);
  const data = pages.data.get(at.folder);
  const rows = isRecord(data) && Array.isArray(data["body"]) ? data["body"] : [];
  const makes = rows.flatMap((r) =>
    isRecord(r) && typeof r["cards"] === "string"
      ? ENTRY_KINDS.filter(
          (k) =>
            k.name === r["cards"] ||
            // A list of posts makes posts here and elsewhere alike.
            (r["cards"] === "post" && k.name === "external"),
        ).map((k) => k.name)
      : [],
  );
  return {
    address: shownAt(at.folder),
    folder: at.folder,
    kind: at.kind?.name,
    slug: at.kind ? ownSlug(at.folder) : undefined,
    draft: isRecord(data) && data["draft"] === true,
    fixed: at.kind ? fixedOf(content, at.folder) : "it is one of the site's own pages",
    makes: [...new Set(makes)],
    usedBy: usesOf(pages, at.folder),
    pictures: picturesUsedOf(pages, at.folder),
  };
};

// ── Writing whole ──────────────────────────────────────────────────────────────────────────────

/** A file's new words, by its path under the content folder. */
type Writes = Map<string, string | Uint8Array>;

/** A page.yaml's document, to change. */
const docOf = (text: string): Document => parseDocument(text);

/** A changed document's words, keeping every line the change didn't touch. */
const wordsOf = (was: string, doc: Document): string => keepLines(was, doc.toString(PRINT));

/**
 * Writes some files and moves or takes away one folder as one change: each YAML file is laid out by
 * the repo's formatter first, so a file it refuses changes nothing; then each file is written beside
 * its place, the folder moves (or goes), and each file takes its place.
 *
 * @param move The folder to move, from and to, under the content folder; `to` undefined takes it away.
 */
const writeChange = (
  content: string,
  writes: Writes,
  move?: { from: string; to: string | undefined },
): void => {
  const placed = [...writes].map(([file, text]) => {
    const at =
      move?.to !== undefined && file.startsWith(`${move.from}/`)
        ? `${move.to}/${file.slice(move.from.length + 1)}`
        : file;
    return { at, text };
  });
  const beside = placed.map(({ at, text }, i) => ({
    // Each file is first written beside where it is now: one inside a folder that moves moves
    // with it, and nothing is in place until every file is written. The name is this write's
    // own, so a second write at the same time never shares it.
    next: join(
      content,
      `${[...writes.keys()][i] as string}.${process.pid}-${randomUUID()}.writing`,
    ),
    at,
    text: at.endsWith(".yaml") && typeof text === "string" ? formatYaml(at, text) : text,
  }));
  const written: string[] = [];
  try {
    for (const { next, text } of beside) {
      mkdirSync(dirname(next), { recursive: true });
      const fd = openSync(next, "w");
      written.push(next);
      try {
        writeFileSync(fd, text);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    }
    if (move?.to !== undefined) {
      mkdirSync(dirname(join(content, move.to)), { recursive: true });
      renameSync(join(content, move.from), join(content, move.to));
    }
  } catch (error) {
    // Nothing has taken its place yet: take away what was written, and the site is as it was.
    for (const next of written) rmSync(next, { force: true });
    throw error;
  }
  // From here each file takes its place. One that can't puts back every file that did, the
  // folder where it was and nothing written beside, so the site is as it was before the change.
  const under = move ? join(content, move.from) + sep : undefined;
  const put: { at: string; was: Buffer | undefined }[] = [];
  try {
    for (const { next, at } of beside) {
      const now =
        move?.to !== undefined && under !== undefined && next.startsWith(under)
          ? join(content, move.to, next.slice(under.length))
          : next;
      const place = join(content, at);
      const was = existsSync(place) ? readFileSync(place) : undefined;
      renameSync(now, place);
      put.push({ at: place, was });
    }
  } catch (error) {
    for (const { at, was } of put.toReversed())
      if (was === undefined) rmSync(at, { force: true });
      else writeFileSync(at, was);
    if (move?.to !== undefined) {
      // Files new to the moved folder were taken away above; the rest go back with it.
      for (const { next } of beside)
        if (under !== undefined && next.startsWith(under))
          rmSync(join(content, move.to, next.slice(under.length)), { force: true });
      renameSync(join(content, move.to), join(content, move.from));
    }
    for (const next of written) rmSync(next, { force: true });
    throw error;
  }
  // A folder taken away goes last, once every file that named it is changed.
  if (move && move.to === undefined)
    rmSync(join(content, move.from), { recursive: true, force: true });
};

/** Takes the path's last part off: the list, or the map, an item sits in. */
const parentOf = (path: readonly (string | number)[]): (string | number)[] => path.slice(0, -1);

/** A pointer's change, as its plan lists it. */
export interface PlannedChange extends Use {
  /** What happens to it, in words: the new address, or that it is taken off. */
  readonly change: string;
}

/** Applies each pointer's change to its file's words; gives the files changed. */
const changeFiles = (
  pages: Pages,
  pointers: readonly Pointer[],
  change: {
    readonly card: (doc: Document, p: Pointer) => void;
    readonly list: (doc: Document, p: Pointer) => void;
    readonly link: (words: string) => string;
    readonly cook: (text: string) => string;
  },
): Writes => {
  const writes: Writes = new Map();
  const byFile = new Map<string, Pointer[]>();
  for (const p of pointers) {
    const file = p.form === "cook" ? `${p.from ? `${p.from}/` : ""}${p.file}` : pageFileOf(p.from);
    byFile.set(file, [...(byFile.get(file) ?? []), p]);
  }
  for (const [file, list] of byFile) {
    const from = list[0]?.from as string;
    if (list[0]?.form === "cook") {
      const was = pages.cooks.get(from)?.[list[0].file] as string;
      writes.set(file, change.cook(was));
      continue;
    }
    const was = pages.texts.get(from) as string;
    const doc = docOf(was);
    // Last first, so taking an item out of a list leaves the earlier paths as they were.
    const last = list.toSorted((a, b) => comparePaths(b.path, a.path));
    for (const p of last) {
      if (p.form === "card") change.card(doc, p);
      else if (p.form === "list") change.list(doc, p);
      else {
        const words = doc.getIn(p.path);
        if (typeof words === "string") doc.setIn(p.path, change.link(words));
      }
    }
    writes.set(file, wordsOf(was, doc));
  }
  return writes;
};

/** Paths in document order: by each part, numbers as numbers. */
const comparePaths = (a: readonly (string | number)[], b: readonly (string | number)[]): number => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i] as string | number;
    const y = b[i] as string | number;
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x - y;
    return String(x).localeCompare(String(y));
  }
  return a.length - b.length;
};

/**
 * An entry's own files, by name: the plain files in its folder. A folder inside it and a hidden
 * file (the Finder's `.DS_Store`) are neither read for a plan nor copied.
 */
const ownFiles = (content: string, folder: string): string[] =>
  readdirSync(join(content, folder), { withFileTypes: true })
    .filter((f) => f.isFile() && !f.name.startsWith("."))
    .map((f) => f.name)
    .toSorted();

/** Every file a plan reads: the entry's own and each that names it. */
const filesOf = (pages: Pages, folder: string, pointers: readonly Pointer[]): string[] => {
  const own = ownFiles(pages.content, folder).map((f) => `${folder}/${f}`);
  const naming = pointers.map((p) =>
    p.form === "cook" ? `${p.from}/${p.file}` : pageFileOf(p.from),
  );
  return [...own, ...naming];
};

// ── Rename ─────────────────────────────────────────────────────────────────────────────────────

/** A rename, planned. */
export interface RenamePlan {
  readonly address: string;
  /** Where it goes: its new address on the site. */
  readonly to: string;
  /** Where the site goes once it has moved: its page, or the list a card-only entry is on. */
  readonly shows: string;
  readonly slug: string;
  readonly changes: readonly PlannedChange[];
  readonly stamp: string;
}

/** Why a slug can't be an entry's, or undefined when it can. */
/** The longest slug an entry takes: an address stays readable, and a folder's name a disk takes. */
export const SLUG_MAX = 80;

const slugProblem = (slug: string): string | undefined =>
  !SLUG.test(slug)
    ? `"${slug}" is not a slug: lower-case letters and digits, words joined by hyphens`
    : slug.length > SLUG_MAX
      ? `a slug is ${SLUG_MAX} characters at most; this one is ${slug.length}`
      : undefined;

/** The folder an entry would move to under a new slug: a hosted post keeps its month. */
const movedFolder = (folder: string, slug: string): string => {
  const base = folder.slice(0, folder.lastIndexOf("/"));
  const name = folder.slice(folder.lastIndexOf("/") + 1);
  const month = folder.startsWith("blog/posts/") ? DATED.exec(name)?.[1] : undefined;
  return `${base}/${month ? `${month}-` : ""}${slug}`;
};

/** Whether a folder, or another page at the same address, is there already. */
const taken = (pages: Pages, folder: string): boolean =>
  existsSync(join(pages.content, folder)) ||
  pages.folders.some((f) => addressOf(f) === addressOf(folder));

const planRename = (pages: Pages, address: string, slug: string) => {
  const { folder, kind } = entryOf(pages, address);
  const fixed = fixedOf(pages.content, folder);
  if (fixed) throw new InputError(`${shownAt(folder)} can't be renamed: ${fixed}`);
  const problem = slugProblem(slug);
  if (problem) throw new InputError(problem);
  const to = movedFolder(folder, slug);
  if (to === folder) throw new InputError(`${shownAt(folder)} has that slug already`);
  if (taken(pages, to)) throw new InputError(`${shownAt(to)} is taken by another page`);
  const pointers = pointersTo(pages, folder);
  const plan: RenamePlan = {
    address: shownAt(folder),
    to: shownAt(to),
    shows: shownAt(kind.page ? to : listOf(pages, folder)),
    slug,
    changes: pointers.map((p) => ({
      id: idOf(p),
      address: seenAt(pages, p.from === folder ? to : p.from),
      title: titleOf(pages, p.from),
      form: p.form,
      where: p.where,
      change: p.form === "cook" ? `./${slug}` : (movedAddress(p.written, folder, to) ?? p.written),
    })),
    stamp: stampOfFiles(pages.content, filesOf(pages, folder, pointers)),
  };
  return { plan, folder, to, pointers };
};

/** Plans moving an entry to a new slug: where it goes and every pointer it fixes. */
export const renamePlan = (content: string, address: string, slug: string): RenamePlan =>
  planRename(readPages(content), address, slug).plan;

/**
 * Moves an entry's folder to a new slug and fixes every pointer to it, as one change. No redirect
 * is written.
 *
 * @param moved Told the folder it left and the one it took, once it has moved.
 * @throws PlanChangedError when a file changed since the plan's stamp.
 */
export const renameEntry = (
  content: string,
  address: string,
  slug: string,
  stamp: string,
  moved?: (from: string, to: string) => void,
): RenamePlan => {
  const pages = readPages(content);
  const { plan, folder, to, pointers } = planRename(pages, address, slug);
  if (plan.stamp !== stamp)
    throw new PlanChangedError("a file changed since the rename was planned", plan);
  const was = ownSlug(folder);
  const writes = changeFiles(pages, pointers, {
    card: (doc, p) => {
      const now = movedAddress(p.written, folder, to) as string;
      if (!p.key) return void doc.setIn(p.path, now);
      const map = doc.getIn(p.path, true);
      const pair = isMap(map) ? map.items[0] : undefined;
      if (pair && isScalar(pair.key)) pair.key.value = now;
    },
    list: (doc, p) => doc.setIn(p.path, movedAddress(p.written, folder, to)),
    link: (words) => moveLinks(words, folder, to),
    cook: (text) => moveCook(text, was, slug),
  });
  writeChange(content, writes, { from: folder, to });
  moved?.(folder, to);
  return plan;
};

// ── Delete ─────────────────────────────────────────────────────────────────────────────────────

/** A delete, planned. */
export interface DeletePlan {
  readonly address: string;
  readonly title: string;
  /** Its folder's files, by name: they go. */
  readonly files: readonly string[];
  /** How many files its media record lists: their copies leave the host by the 30-day clean-up. */
  readonly hosted: number;
  readonly changes: readonly PlannedChange[];
  /** The page the site goes to once it is gone: its list. */
  readonly next: string;
  readonly stamp: string;
}

/** What taking a pointer off does, in words. */
const DROPS: Readonly<Record<Pointer["form"], string>> = {
  card: "taken off",
  list: "taken out of the list",
  link: "link becomes plain words",
  cook: "becomes a plain ingredient",
};

/** What a delete does to a link it can't take out on its own: a reference, or HTML. */
const LEFT = "left as written: change it by hand";

/** The nearest page above a folder: an entry's list. */
const listOf = (pages: Pages, folder: string): string => {
  let at = folder;
  while (at) {
    at = at.includes("/") ? at.slice(0, at.lastIndexOf("/")) : "";
    if (pages.folders.includes(at)) return at;
  }
  return "";
};

const planDelete = (pages: Pages, address: string) => {
  const { folder } = entryOf(pages, address);
  const pointers = pointersTo(pages, folder).filter((p) => p.from !== folder);
  const plan: DeletePlan = {
    address: shownAt(folder),
    title: titleOf(pages, folder),
    files: readdirSync(join(pages.content, folder)).toSorted(),
    hosted: picturesIn(join(pages.content, folder)) ?? 0,
    changes: pointers.map((p) => ({
      id: idOf(p),
      address: seenAt(pages, p.from),
      title: titleOf(pages, p.from),
      form: p.form,
      where: p.where,
      change: p.form === "link" && p.how ? LEFT : DROPS[p.form],
    })),
    next: shownAt(listOf(pages, folder)),
    stamp: stampOfFiles(pages.content, filesOf(pages, folder, pointers)),
  };
  return { plan, folder, pointers };
};

/** Plans taking an entry away: its files, its media, and what happens to each pointer to it. */
export const deletePlan = (content: string, address: string): DeletePlan =>
  planDelete(readPages(content), address).plan;

/** Takes a list item out; a list left empty goes too, and a cards row left with none goes whole. */
const dropItem = (doc: Document, path: readonly (string | number)[]): void => {
  doc.deleteIn(path);
  const list = parentOf(path);
  const left = doc.getIn(list, true);
  if (!isSeq(left) || left.items.length > 0) return;
  // An emptied cards row goes whole (`body.3`); an emptied list of addresses, its key.
  doc.deleteIn(list.at(-1) === "cards" ? parentOf(list) : list);
};

/**
 * Takes an entry away as one change: its folder goes, and every pointer to it is taken off.
 *
 * @param bin Where its folder is copied first, so it can be put back: the trash's place for this
 *   delete. Left out, the folder goes for good.
 * @param gone Told the folder that went, once it has.
 * @throws PlanChangedError when a file changed since the plan's stamp.
 */
export const deleteEntry = (
  content: string,
  address: string,
  stamp: string,
  bin?: string,
  gone?: (folder: string) => void,
): DeletePlan => {
  const pages = readPages(content);
  const { plan, folder, pointers } = planDelete(pages, address);
  if (plan.stamp !== stamp)
    throw new PlanChangedError("a file changed since the delete was planned", plan);
  const writes = changeFiles(pages, pointers, {
    card: (doc, p) => dropItem(doc, p.path),
    list: (doc, p) => dropItem(doc, p.path),
    link: (words) => dropLinks(words, folder),
    cook: (text) => dropCook(text, ownSlug(folder), plan.title),
  });
  if (bin !== undefined) {
    mkdirSync(dirname(join(bin, folder)), { recursive: true });
    cpSync(join(content, folder), join(bin, folder), { recursive: true });
  }
  try {
    writeChange(content, writes, { from: folder, to: undefined });
  } catch (error) {
    // Nothing went: its copy in the trash would only be a second one.
    if (bin !== undefined) rmSync(bin, { recursive: true, force: true });
    throw error;
  }
  gone?.(folder);
  return plan;
};

// ── New and Duplicate ──────────────────────────────────────────────────────────────────────────

/** The values a key takes from a list in site.yaml, and the words each shows. */
export interface Choices {
  readonly values: readonly { readonly value: string; readonly words: string }[];
  /** Whether it takes several (a list of labels). */
  readonly many: boolean;
}

/** What + New asks for a kind: the keys a new entry can't be made without. */
export interface NewForm {
  readonly kind: string;
  /**
   * Facts asked, beyond the title and date: only what can't be held for later (a link's address,
   * a project's repository, a recipe's servings). Every other fact is guessed or held.
   */
  readonly asks: readonly string[];
  /** For each key asked that takes a label, its values. */
  readonly choices: Readonly<Record<string, Choices>>;
  /** The keys asked that take a list of words, such as a role's titles: one is typed at New. */
  readonly lists: readonly string[];
  /** Values a new entry starts with, by key (its date: today, as the kind dates its entries). */
  readonly starts: Readonly<Record<string, unknown>>;
  /** The keys asked that take a whole number, such as a recipe's servings. */
  readonly numbers: readonly string[];
  /** What an asked key is filled in with at first: the value most entries of the kind share. */
  readonly suggests: Readonly<Record<string, string>>;
  /** How the kind dates its entries, for New's date: none for a kind that takes no date. */
  readonly date?: "day" | "month" | "year" | undefined;
  /** Whether New starts it from a folder of pictures: an album. */
  readonly folder?: true;
}

/** Keys a kind's rule needs one of, asked at New beside its required keys. */
const EITHER: Readonly<Record<string, readonly string[]>> = {
  software: ["repo"],
  external: ["url"],
};

/** Facts every new entry of a kind starts with, where its rule needs one: a project's build. */
const TEMPLATE_FACTS: Readonly<Record<string, Record<string, unknown>>> = {
  project: { build: {} },
};

/**
 * The first words of a new recipe's Cooklang: how many it serves, as New asked, and its steps
 * marked for Mark to write. A project's guide is its own choice, so a new project gets none.
 */
const recipeStart = (servings: number): string =>
  `---\nservings: ${servings}\n---\n\n[confirm the steps]\n`;

/** What New asks a new recipe beside its page's facts: its Cooklang's servings. */
const COOK_ASKS: Readonly<Record<string, readonly string[]>> = { recipe: ["servings"] };

/** A problem's words for the panel: the site's own, or plainer ones for what the schema says. */
const plainly = (message: string): string =>
  message.endsWith("received undefined")
    ? "needed to make the page"
    : /^Invalid input: expected (\w+)/.test(message)
      ? `not the right kind of value (${/expected (\w+)/.exec(message)?.[1] as string} wanted)`
      : message;

/** A kind's date for today: a day, a month or a year, whichever its rule takes. */
const today = (kind: Kind, site: Site, now: Date): string | undefined => {
  const date = kind.facts(labelsFrom(site))["date"];
  if (!date) return undefined;
  const day = now.toISOString().slice(0, 10);
  return [day, day.slice(0, 7), day.slice(0, 4)].find((d) => z.safeParse(date, d).success);
};

/** A kind by its name, among the kinds of entry. */
const entryKind = (name: string): Kind => {
  const kind = ENTRY_KINDS.find((k) => k.name === name);
  if (!kind) throw new InputError(`"${name}" is no kind of entry`);
  return kind;
};

/** The page a new entry starts as, before what was asked is filled in. */
const startOf = (kind: Kind, site: Site, now: Date): Record<string, unknown> => {
  const own = kind.facts(labelsFrom(site));
  // Each kind gets today as it dates entries: a day where its rule takes one.
  const date = today(kind, site, now) ?? Number(now.getUTCFullYear());
  const needs = problemsOf(kind, site, { title: "-" });
  return {
    ...(("date" in own || "date" in needs) && { date }),
    ...TEMPLATE_FACTS[kind.name],
  };
};

/** Problems with a page in the short form, by key (`` for the page as a whole). */
const problemsOf = (kind: Kind, site: Site, page: unknown): Record<string, string> => {
  const short = readShort(page, kind.shape);
  const found: Record<string, string> = {};
  for (const i of short.issues) found[String(i.path[0] ?? "")] ??= plainly(i.message);
  const result = kindSchema(kind, labelsFrom(site)).safeParse(short.page);
  if (!result.success)
    for (const i of result.error.issues) found[String(i.path[0] ?? "")] ??= plainly(i.message);
  return found;
};

/** Where a page's key sits in page.yaml: a shared key at the top, any other under facts. */
const SHARED = new Set<string>(SHARED_KEYS);

/** A page in the short form, from its keys as the model names them. */
const shortOf = (keys: Readonly<Record<string, unknown>>): Record<string, unknown> => {
  const top: Record<string, unknown> = {};
  const facts: Record<string, unknown> = {};
  for (const k of SHARED_KEYS) if (keys[k] !== undefined) top[k] = keys[k];
  for (const [k, v] of Object.entries(keys)) if (!SHARED.has(k)) facts[k] = v;
  return { ...top, ...(Object.keys(facts).length > 0 && { facts }) };
};

/** A schema's own schema, under the optional or default it is wrapped in. */
const inner = (schema: z.ZodType): z.ZodType => {
  let at: z.ZodType = schema;
  while (at instanceof z.ZodOptional || at instanceof z.ZodDefault) at = at.unwrap() as z.ZodType;
  return at;
};

/** The list in site.yaml a key takes its values from, if it takes labels. */
const labelOf = (schema: z.ZodType): { path: string; many: boolean } | undefined => {
  const own = inner(schema);
  const one = own instanceof z.ZodArray ? inner(own.element as z.ZodType) : own;
  const path = one.meta()?.["x-labels"];
  return typeof path === "string" ? { path, many: own instanceof z.ZodArray } : undefined;
};

/** A key's value in an entry's page, at the top or under its facts. */
const valueIn = (data: unknown, key: string): unknown =>
  isRecord(data)
    ? (data[key] ?? (isRecord(data["facts"]) ? data["facts"][key] : undefined))
    : undefined;

/** The entries of a kind as their pages read, drafts too, and never a folder kept aside (`_…`). */
const entriesOf = (pages: Pages, kind: Kind): unknown[] =>
  pages.folders
    .filter((f) => f.startsWith(`${baseOf(kind)}/`) && !ownSlug(f).startsWith("_"))
    .map((f) => pages.data.get(f));

/** A label's value most entries of a kind take, or its list's first: New's guess for it. */
const likeliest = (pages: Pages, kind: Kind, key: string, values: readonly string[]): string => {
  const counts = new Map<string, number>();
  for (const data of entriesOf(pages, kind)) {
    const value = valueIn(data, key);
    for (const v of Array.isArray(value) ? value : [value])
      if (typeof v === "string" && values.includes(v)) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const [best] = [...counts].toSorted((a, b) => b[1] - a[1]);
  return best?.[0] ?? (values[0] as string);
};

/** What New fills a fact in with before it is looked at: held, so the draft waits for it. */
interface Filled {
  readonly keys: Record<string, unknown>;
  /** The labels guessed, by key: each gets its mark in a comment beside it. */
  readonly guessed: readonly string[];
  /** The keys it found nothing for that the site takes: New asks them. */
  readonly left: readonly string[];
}

/**
 * Fills in every fact a draft needs that wasn't given: a label with the value most entries take,
 * a word fact (or a list of words) with its held mark. A key no such value clears is left to ask.
 */
const fillIn = (
  kind: Kind,
  site: Site,
  pages: Pages,
  given: Readonly<Record<string, unknown>>,
): Filled => {
  const keys: Record<string, unknown> = { ...given };
  const own = kind.facts(labelsFrom(site));
  const guessed: string[] = [];
  const left: string[] = [];
  const asked = new Set(["", "title", "date", "slug", ...(EITHER[kind.name] ?? [])]);
  for (const key of Object.keys(problemsOf(kind, site, shortOf(keys)))) {
    // What was typed stays as typed, for its problem to show at its field.
    if (asked.has(key) || given[key] !== undefined) continue;
    const label = own[key] === undefined ? undefined : labelOf(own[key] as z.ZodType);
    const values = label ? valuesOf(site, label.path) : [];
    const mark = confirmMark(wordsOfKey(key));
    // A label takes the value most entries do; a word fact one more than half share, or its mark.
    const guess = label
      ? values.length > 0
        ? likeliest(pages, kind, key, values)
        : undefined
      : sharedValues(pages, kind, [key])[key];
    const guesses =
      guess === undefined ? [] : label?.many ? [[guess]] : [guess, ...(label ? [] : [[guess]])];
    const tries = [...guesses, ...(label ? [] : [mark, [mark]])];
    const fits = tries.find(
      (value) => !(key in problemsOf(kind, site, shortOf({ ...keys, [key]: value }))),
    );
    if (fits === undefined) left.push(key);
    else {
      keys[key] = fits;
      if (guesses.includes(fits)) guessed.push(key);
    }
  }
  return { keys, guessed, left };
};

/** What + New asks for a kind, and what it starts with. */
export const newForm = (content: string, name: string, now: Date = new Date()): NewForm => {
  const kind = entryKind(name);
  const site = siteOf(content);
  const pages = readPages(content);
  const starts = startOf(kind, site, now);
  // A draft needs only its title and date: whatever else can be guessed or held is, not asked.
  const { left } = fillIn(kind, site, pages, { title: "-", ...starts });
  const asks = [...left, ...(EITHER[kind.name] ?? [])];
  const own = kind.facts(labelsFrom(site));
  // A label is asked only when its list in the settings is empty, so there is nothing to guess.
  const choices = Object.fromEntries(
    asks.flatMap((key) => {
      const label = own[key] === undefined ? undefined : labelOf(own[key] as z.ZodType);
      return label ? [[key, { values: [], many: label.many }]] : [];
    }),
  );
  const lists = asks.filter(
    (key) => !(key in choices) && own[key] && inner(own[key] as z.ZodType) instanceof z.ZodArray,
  );
  const numbers = [...(COOK_ASKS[kind.name] ?? [])];
  const words = asks.filter((k) => !(k in choices) && !lists.includes(k));
  return {
    kind: kind.name,
    asks: [...asks, ...numbers],
    choices,
    lists,
    starts: { ...starts, ...(kind.cook === "recipe" && { servings: SERVES }) },
    numbers,
    suggests: sharedValues(pages, kind, words),
    date: dateOf(starts["date"]),
    ...(kind.name === "album" && { folder: true as const }),
  };
};

/** A date's precision by its length: a year, a month, or a day. */
const PRECISION: Readonly<Record<number, NewForm["date"]>> = { 4: "year", 7: "month", 10: "day" };

/**
 * How a kind dates its entries, by the date New starts it with: a kind with no rule of its own
 * starts with the year, and takes any day.
 */
const dateOf = (date: unknown): NewForm["date"] =>
  typeof date === "string" ? PRECISION[date.length] : date === undefined ? undefined : "day";

/**
 * A date as typed at New, cut to what a kind's rule takes (a day typed for a kind dated by the
 * month keeps its month). Anything else is sent as typed, for the rule to say what is wrong.
 */
const dateFor = (start: unknown, typed: unknown): unknown => {
  const text = typeof typed === "string" ? typed.trim() : "";
  if (!text) return start;
  return typeof start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? text.slice(0, start.length)
    : text;
};

/** How many a new recipe serves until its page says otherwise. */
const SERVES = 4;

/**
 * The value most entries of a kind share for each key, where more than half of them do: every
 * album's camera, say. A key with no such value isn't suggested.
 */
const sharedValues = (
  pages: Pages,
  kind: Kind,
  keys: readonly string[],
): Record<string, string> => {
  const entries = pages.folders
    .filter((f) => f.startsWith(`${baseOf(kind)}/`) && !ownSlug(f).startsWith("_"))
    .map((f) => pages.data.get(f))
    .map((d) => (isRecord(d) && isRecord(d["facts"]) ? d["facts"] : {}));
  const found: Record<string, string> = {};
  for (const key of keys) {
    const counts = new Map<string, number>();
    for (const facts of entries) {
      const value = facts[key];
      if (typeof value === "string") counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    const [best] = [...counts].toSorted((a, b) => b[1] - a[1]);
    if (best && entries.length > 1 && best[1] * 2 > entries.length) found[key] = best[0];
  }
  return found;
};

/** A slug from a title that no page has yet: the title's, then with -2, -3… */
const freeSlug = (pages: Pages, kind: Kind, title: string, month?: string): string => {
  const whole = slugOf(title);
  if (!whole) throw new InputError("a title needs letters or digits to make a slug from");
  // A long title's slug ends at the last whole word that fits, with room for -2, -3…
  const cut = whole.slice(0, SLUG_MAX - 3);
  const base =
    whole.length <= SLUG_MAX - 3
      ? whole
      : cut.includes("-")
        ? cut.slice(0, cut.lastIndexOf("-"))
        : cut;
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!taken(pages, `${baseOf(kind)}/${month ? `${month}-` : ""}${slug}`)) return slug;
  }
};

/** What making or copying an entry asks for. */
export interface Making {
  readonly kind: string;
  readonly title: string;
  /** Its slug; one from the title when left out. */
  readonly slug?: string | undefined;
  /** The facts asked for, by key. */
  readonly facts?: Readonly<Record<string, unknown>> | undefined;
}

/** An entry made, or why not, by key. */
export type Made =
  | {
      readonly ok: true;
      readonly address: string;
      readonly folder: string;
      /** Where the site goes to show it: its page, or the list a card-only entry is on. */
      readonly shows: string;
    }
  | { readonly ok: false; readonly problems: Readonly<Record<string, string>> };

/** The folder for a new entry of a kind. */
const folderFor = (
  pages: Pages,
  kind: Kind,
  title: string,
  slug: string | undefined,
  date: unknown,
) => {
  const month =
    kind.name === "post" || kind.name === "external" ? String(date ?? "").slice(0, 7) : undefined;
  const dated = month && /^\d{4}-\d{2}$/.test(month) ? month : undefined;
  const chosen = slug ?? freeSlug(pages, kind, title, dated);
  const problem = slugProblem(chosen);
  if (problem) return { problem };
  const folder = `${baseOf(kind)}/${dated ? `${dated}-` : ""}${chosen}`;
  if (taken(pages, folder)) return { problem: `${shownAt(folder)} is taken by another page` };
  return { folder };
};

/**
 * Makes a new entry as a draft, from its kind's template and what was asked: its folder, its
 * page.yaml and, for a recipe or a project's guide, its Cooklang file. Nothing is written while a
 * key's value would fail the site's rules.
 */
export const newEntry = (content: string, making: Making, now: Date = new Date()): Made => {
  const kind = entryKind(making.kind);
  const site = siteOf(content);
  const pages = readPages(content);
  const title = making.title.trim();
  if (!title) return { ok: false, problems: { title: "a page needs a title" } };
  const { servings, date, ...facts } = making.facts ?? {};
  const start = startOf(kind, site, now);
  const given: Record<string, unknown> = {
    title,
    ...start,
    ...("date" in start && { date: dateFor(start["date"], date) }),
    ...Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== "" && v !== undefined)),
    draft: true,
  };
  const { keys, guessed } = fillIn(kind, site, pages, given);
  // Its facts go in the order its kind lists them, typed or held alike.
  const order = Object.keys(kind.facts(labelsFrom(site)));
  const at = (k: string): number => (order.includes(k) ? order.indexOf(k) : order.length);
  const page = shortOf(
    Object.fromEntries(Object.entries(keys).toSorted(([a], [b]) => at(a) - at(b))),
  );
  const problems = problemsOf(kind, site, page);
  const serves = servings === undefined || servings === "" ? SERVES : Number(servings);
  if (kind.cook === "recipe" && !(Number.isInteger(serves) && serves > 0))
    problems["servings"] = "a whole number of servings, such as 4";
  const to = folderFor(pages, kind, title, making.slug, keys["date"]);
  if (to.problem) problems["slug"] = to.problem;
  if (Object.keys(problems).length > 0 || !to.folder) return { ok: false, problems };
  const doc = new Document(page);
  for (const key of guessed)
    markGuess(doc, SHARED.has(key) ? [key] : ["facts", key], wordsOfKey(key));
  const writes: Writes = new Map([[pageFileOf(to.folder), doc.toString(PRINT)]]);
  if (kind.cook === "recipe") writes.set(`${to.folder}/recipe.cook`, recipeStart(serves));
  writeChange(content, writes);
  return made(pages, kind, to.folder);
};

/** What a new album starts with from the folder its pictures are in. */
export interface FromFolder {
  /** What the folder's files say: how many, their dates, cameras and towns. */
  readonly found: FolderFacts;
  /** A title from the folder's name. */
  readonly title: string;
  /** The facts its files tell, by key, for New to send with what is typed. */
  readonly facts: Readonly<Record<string, unknown>>;
}

/** A value New holds for later, from a template: a fact to confirm or a guess. */
const HELD_VALUE = /\[confirm|⟦/;

/**
 * What a new album's folder tells New: its dates, kinds of picture, region, place, cameras and
 * lenses. What the files can't tell is left for New to fill in as it does for any draft.
 */
export const albumFrom = (found: FolderFacts): FromFolder => {
  const timed = found.first && found.last ? found : { ...found, first: "", last: "" };
  const facts = Object.fromEntries(
    Object.entries(albumFacts(found.title, timed)).filter(
      ([key, value]) =>
        key !== "title" &&
        key !== "intro" &&
        value !== "" &&
        !(typeof value === "string" && HELD_VALUE.test(value)),
    ),
  );
  return { found, title: found.title, facts };
};

/** An entry made, with where the site goes to show it. */
const made = (pages: Pages, kind: Kind, folder: string): Made => ({
  ok: true,
  address: shownAt(folder),
  folder,
  shows: shownAt(kind.page ? folder : listOf(pages, folder)),
});

/** A key's place among the shared keys; any other key comes after them. */
const rank = (k: unknown): number => {
  const at = SHARED_KEYS.indexOf(String(k) as (typeof SHARED_KEYS)[number]);
  return at === -1 ? SHARED_KEYS.length : at;
};

/** Sets a shared key, a new one in its place among the shared keys (after title, before facts). */
const setShared = (doc: Document, key: string, value: unknown): void => {
  const map = doc.contents;
  if (!isMap(map) || map.has(key)) return void doc.set(key, value);
  const mine = rank(key);
  const at = map.items.findIndex(
    (pair) => rank(isScalar(pair.key) ? pair.key.value : pair.key) > mine,
  );
  const pair = doc.createPair(key, value);
  map.items.splice(at === -1 ? map.items.length : at, 0, pair);
};

/** Rows of a body tied to a picture or naming pictures by number, which a copy has none of. */
const PICTURE_ROW = new Set(["media"]);

/** Keys of a body row that tie it to a picture by number. */
const PICTURE_KEYS = ["after", "before"];

/**
 * A copy of a page.yaml with nothing that names its pictures: no covers, no media rows, no row
 * tied to a picture, no fact naming a file by number. Comments and the rest stay as written.
 */
const withoutMedia = (doc: Document): void => {
  doc.deleteIn(["covers"]);
  doc.deleteIn(["pin"]);
  const body = doc.get("body", true);
  if (isSeq(body)) {
    body.items = body.items.filter(
      (row) =>
        !(isMap(row) && PICTURE_ROW.has(String((row.items[0]?.key as { value?: unknown })?.value))),
    );
    for (const row of body.items) if (isMap(row)) for (const k of PICTURE_KEYS) row.delete(k);
    if (body.items.length === 0) doc.delete("body");
  }
  const facts = doc.get("facts", true);
  if (!isMap(facts)) return;
  facts.delete("steps");
  const links = facts.get("links", true);
  if (isMap(links))
    links.items = links.items.filter(
      (pair) => !(isScalar(pair.value) && typeof pair.value.value === "number"),
    );
  for (const part of ["design"]) {
    const at = facts.get(part, true);
    if (isMap(at) && typeof at.get("plans") === "number") at.delete("plans");
  }
};

/**
 * Copies an entry as a new draft under a new title and slug: its page.yaml and Cooklang, never
 * its media. Its place in the list is after every entry there.
 */
export const duplicateEntry = (
  content: string,
  address: string,
  title: string,
  slug?: string,
): Made => {
  const pages = readPages(content);
  const { folder, kind } = entryOf(pages, address);
  const name = title.trim();
  if (!name) return { ok: false, problems: { title: "a page needs a title" } };
  const was = pages.texts.get(folder) as string;
  const doc = docOf(was);
  doc.set("title", name);
  setShared(doc, "draft", true);
  withoutMedia(doc);
  const data = doc.toJS() as Record<string, unknown>;
  const at = folderFor(pages, kind, name, slug, data["date"]);
  if (at.problem || !at.folder) return { ok: false, problems: { slug: at.problem as string } };
  const writes: Writes = new Map([[pageFileOf(at.folder), wordsOf(was, doc)]]);
  // Its other files go with it (Cooklang, a picture its words show); its media record never does.
  for (const file of ownFiles(content, folder))
    if (file !== "page.yaml" && file !== "media.yaml" && !file.endsWith(".writing"))
      writes.set(`${at.folder}/${file}`, readFileSync(join(content, folder, file)));
  writeChange(content, writes);
  return made(pages, kind, at.folder);
};

// ── Rows ───────────────────────────────────────────────────────────────────────────────────────

/** The rows a body row's copy takes: a section and every row under it, or the one row. */
const rowsOfCopy = (body: readonly unknown[], at: number): number => {
  const row = body[at];
  if (!isRecord(row) || !("section" in row)) return 1;
  let end = at + 1;
  while (end < body.length && !(isRecord(body[end]) && "section" in (body[end] as object))) end++;
  return end - at;
};

/**
 * A page.yaml's words with one body row copied in after itself: a section with every row under
 * it, or one block. A row's own id isn't copied, so the copy gets its own link.
 */
export const duplicateRowIn = (text: string, at: number): string => {
  const doc = docOf(text);
  const body = doc.get("body", true);
  if (!isSeq(body) || at < 0 || at >= body.items.length)
    throw new InputError(`the page has no row ${at + 1}`);
  const count = rowsOfCopy(body.toJSON() as unknown[], at);
  const copies = body.items.slice(at, at + count).map((row) => {
    const copy = doc.createNode((row as { toJSON: () => unknown }).toJSON()) as ReturnType<
      Document["createNode"]
    >;
    if (isMap(copy)) copy.delete("id");
    return copy;
  });
  body.items.splice(at + count, 0, ...copies);
  return wordsOf(text, doc);
};

/**
 * Copies one row of a page's body in after itself (a section with every row under it), over the
 * version the panel read.
 *
 * @returns The page as it is now.
 * @throws StaleError when the file changed since `stamp`.
 */
export const duplicateRow = (
  content: string,
  address: string,
  stamp: string,
  row: number,
): PageView => {
  const page = readView(content, address);
  if (page.file === undefined) throw new InputError(`${address} has no page.yaml to write to`);
  const was = read(content, page.file);
  if (stampOf(was) !== stamp) throw new StaleError(`${page.file} changed since the panel read it`);
  writeChange(content, new Map([[page.file, duplicateRowIn(was, row)]]));
  return readView(content, address) as PageView;
};
