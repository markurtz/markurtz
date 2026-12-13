// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Lab projects: one `.build` file each in `src/content/projects/`. The facts on top are checked by
 * the strict project schema (`schema.ts`); the steps below are Cooklang, read by the same pinned
 * parser as the recipes, with `@` for materials, `#` for tools and `~` for waits. Downloads live in
 * `public/lab/projects/<slug>/`, and one the facts list but the folder lacks stops the build. Any
 * mistake names the file and the key.
 *
 * @module
 */

import { Parser } from "@cooklang/cooklang";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { parse } from "yaml";

import { ContentError, type Entry } from "./load.ts";
import {
  schemasFor,
  type CheckedProjectFacts,
  type Labels,
  type ProjectFile,
  type ProjectFileRole,
  type ProjectItem,
  type ProjectLicense,
  type ProjectMake,
  type ProjectMaterial,
  type ProjectRecord,
  type ProjectSection,
  type ProjectStepPart,
} from "./schema.ts";
import { unitOf, type Amount } from "../recipe-units.ts";
import { siteConfig } from "../../site.config.ts";

/** The projects folder, inside the content folder. */
export const PROJECTS_DIR = "projects";
/** A project file's extension. */
export const PROJECT_EXT = ".build";
/** Where a project's downloads are served from, under `public/`. */
export const projectFolder = (slug: string): string => `lab/projects/${slug}`;

/** Each format a download may be, by extension: its short name and MIME type. */
const FORMATS: Readonly<Record<string, readonly [name: string, mime: string]>> = {
  ".step": ["STEP", "model/step"],
  ".stp": ["STEP", "model/step"],
  ".3mf": ["3MF", "model/3mf"],
  ".stl": ["STL", "model/stl"],
  ".obj": ["OBJ", "model/obj"],
  ".dxf": ["DXF", "image/vnd.dxf"],
  ".svg": ["SVG", "image/svg+xml"],
  ".pdf": ["PDF", "application/pdf"],
  ".csv": ["CSV", "text/csv"],
  ".zip": ["ZIP", "application/zip"],
  ".scad": ["SCAD", "text/plain"],
  ".f3d": ["F3D", "application/octet-stream"],
  ".fcstd": ["FCStd", "application/octet-stream"],
  ".skp": ["SKP", "application/octet-stream"],
  ".kicad_pro": ["KiCad", "application/octet-stream"],
  ".ino": ["INO", "text/plain"],
  ".py": ["PY", "text/x-python"],
  ".png": ["PNG", "image/png"],
  ".jpg": ["JPG", "image/jpeg"],
  ".txt": ["TXT", "text/plain"],
  ".md": ["MD", "text/markdown"],
};

/** Which of the three licenses covers a file of each role: plans and templates are docs. */
export const LICENSE_OF: Readonly<Record<ProjectFileRole, keyof ProjectLicense>> = {
  plans: "docs",
  model: "hardware",
  print: "hardware",
  source: "hardware",
  cutlist: "docs",
  template: "docs",
  bom: "hardware",
  firmware: "software",
  other: "docs",
};

/** A number as the parser gives it: plain, or a fraction such as 1 1/2. */
type Num =
  | { type: "regular"; value: number }
  | { type: "fraction"; value: { whole: number; num: number; den: number } };
type Value =
  | { type: "number"; value: Num }
  | { type: "range"; value: { start: Num; end: Num } }
  | { type: "text"; value: string };
interface Quantity {
  value: Value;
  unit: string | null;
  scalable: boolean;
}
/** What the Cooklang parser gives back, as much of it as a project reads. */
interface Parsed {
  sections: {
    name: string | null;
    content: (
      | {
          type: "step";
          value: { items: { type: string; value?: string; index?: number }[] };
        }
      | { type: "text"; value: string }
    )[];
  }[];
  ingredients: {
    name: string;
    quantity: Quantity | null;
    note: string | null;
    modifiers: string;
  }[];
  cookware: { name: string }[];
  timers: { name: string | null; quantity: Quantity | null }[];
}

/** A parsed number's value. */
const num = (n: Num): number =>
  n.type === "regular" ? n.value : n.value.whole + n.value.num / (n.value.den || 1);

/** A parsed quantity as an amount, or its words when it has no number. */
const amountOf = (q: Quantity | null): { amount?: Amount; words?: string } => {
  if (!q) return {};
  const unit = unitOf(q.unit ?? "");
  const fixed = !q.scalable;
  if (q.value.type === "number") return { amount: { from: num(q.value.value), unit, fixed } };
  if (q.value.type === "range")
    return { amount: { from: num(q.value.value.start), to: num(q.value.value.end), unit, fixed } };
  return { words: [q.value.value, q.unit].filter(Boolean).join(" ") };
};

/** Splits a file into its facts and its steps. */
const split = (file: string, raw: string): { facts: unknown; body: string } => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) throw new ContentError(file, ["the facts at the top need --- above and below them"]);
  try {
    // Both groups always match, if only the empty string.
    return { facts: parse(m[1] as string) ?? {}, body: m[2] as string };
  } catch (error) {
    // The YAML parser throws only Errors.
    throw new ContentError(file, [`facts: ${(error as Error).message}`]);
  }
};

/** The Cooklang parser's reading of the steps, or a ContentError naming the file. */
const parseSteps = (file: string, body: string): Parsed => {
  try {
    return (new Parser().parse(body) as unknown as { recipe: Parsed }).recipe;
  } catch (error) {
    // The parser stops with a RuntimeError on marks it can't read, such as `~{}`.
    throw new ContentError(file, [
      `steps: ${String(error)}; check every @material{}, #tool{} and ~wait{qty%unit}`,
    ]);
  }
};

/** The steps as sections of steps and tips, with the step numbers running through all of them. */
const sectionsOf = (r: Parsed, issues: string[]): ProjectSection[] => {
  let n = 0;
  return r.sections
    .map((s): ProjectSection => ({
      name: s.name ?? undefined,
      items: s.content.map((c): ProjectItem => {
        if (c.type === "text") return { kind: "tip", text: c.value.trim() };
        const parts = c.value.items.map((it): ProjectStepPart => {
          const i = it.index ?? 0;
          if (it.type === "ingredient") return { kind: "material", index: i };
          if (it.type === "cookware") return { kind: "tool", name: r.cookware[i]?.name ?? "" };
          if (it.type === "timer") {
            const tm = r.timers[i];
            const { amount } = amountOf(tm?.quantity ?? null);
            if (amount) return { kind: "timer", amount, name: tm?.name ?? undefined };
            issues.push(`steps: the wait "${tm?.name ?? "~"}" needs a time, such as ~glue{1%hour}`);
            return { kind: "text", text: tm?.name ?? "" };
          }
          return { kind: "text", text: it.value ?? "" };
        });
        return { kind: "step", n: ++n, parts };
      }),
    }))
    .filter((s) => s.items.length > 0);
};

/** The three licenses: the project's own where it sets them, else the site's. */
const licenseOf = (own: CheckedProjectFacts["license"]): ProjectLicense => {
  const site = siteConfig.lab.license;
  if (own === undefined) return site;
  if (typeof own === "string") return { hardware: own, software: own, docs: own };
  return {
    hardware: own.hardware ?? site.hardware,
    software: own.software ?? site.software,
    docs: own.docs ?? site.docs,
  };
};

/** The downloads, each checked for in the public folder unless the project is a sample. */
const filesOf = (
  slug: string,
  f: CheckedProjectFacts,
  license: ProjectLicense,
  publicDir: string,
  issues: string[],
): ProjectFile[] =>
  (f.files ?? []).map((x, i): ProjectFile => {
    const path = `${projectFolder(slug)}/${x.file}`;
    const on = join(publicDir, path);
    const there = existsSync(on);
    if (!there && !f.sample) issues.push(`files.${i}.file: public/${path} doesn't exist`);
    const [format, mime] = FORMATS[extname(x.file).toLowerCase()] ?? [
      extname(x.file).slice(1).toUpperCase() || "FILE",
      "application/octet-stream",
    ];
    return {
      role: x.role,
      file: x.file,
      path,
      format,
      mime,
      label: x.label,
      app: x.app,
      note: x.note,
      license: x.license ?? license[LICENSE_OF[x.role]],
      bytes: there ? statSync(on).size : undefined,
    };
  });

/**
 * One project file, read and checked.
 *
 * @param file The file's path, for messages.
 * @param slug Its name without `.build`, which is its address.
 * @param raw Its text.
 * @param labels The labels file.
 * @param publicDir The site's `public/` folder, where its downloads are.
 */
export const readProject = (
  file: string,
  slug: string,
  raw: string,
  labels: Labels,
  publicDir: string,
): ProjectRecord => {
  const { facts, body } = split(file, raw);
  const checked = schemasFor(labels).projects.safeParse(facts);
  if (!checked.success)
    throw new ContentError(
      file,
      checked.error.issues.map((i) => `${i.path.map(String).join(".") || "facts"}: ${i.message}`),
    );
  const f = checked.data;
  const issues: string[] = [];
  const r = body.trim() ? parseSteps(file, body) : undefined;
  const marked = (r?.ingredients ?? []).map((i): ProjectMaterial =>
    Object.assign({ name: i.name }, amountOf(i.quantity), {
      optional: i.modifiers.includes("OPT"),
      note: i.note ?? undefined,
    }),
  );
  for (const m of marked)
    if (m.amount?.unit && !/^[a-z ³²]+$/i.test(m.amount.unit))
      issues.push(`steps: the unit "${m.amount.unit}" of ${m.name} can't be read`);
  const sections = r ? sectionsOf(r, issues) : [];
  const license = licenseOf(f.license);
  const files = filesOf(slug, f, license, publicDir, issues);
  if (issues.length > 0) throw new ContentError(file, issues);
  const named = new Set(marked.map((m) => m.name.toLowerCase()));
  const make: ProjectMake = {
    sample: f.sample === true,
    craft: f.craft,
    difficulty: f.difficulty,
    makes: f.makes,
    units: f.units ?? (f.craft === "3d-print" ? "metric" : "imperial"),
    time: f["build time"],
    cost: f.cost,
    dims: f.dims,
    license,
    print: f.print,
    cuts: (f.cuts ?? []).map(([part, count, length, width, thickness, material, note]) => ({
      part,
      count,
      length,
      width,
      thickness,
      material,
      note,
    })),
    files,
    materials: [
      ...marked,
      ...(f.materials ?? [])
        .filter((m) => !named.has(m.toLowerCase()))
        .map((name) => ({ name, optional: false })),
    ],
    tools: [...new Set([...(r?.cookware ?? []).map((c) => c.name), ...(f.tools ?? [])])],
    sections,
  };
  const {
    sample: _sample,
    craft: _craft,
    difficulty: _difficulty,
    makes: _makes,
    units: _units,
    "build time": _time,
    cost: _cost,
    dims: _dims,
    license: _license,
    materials: _materials,
    tools: _tools,
    print: _print,
    cuts: _cuts,
    files: _files,
    ...record
  } = f;
  return { ...record, slug, make };
};

/**
 * Every project file in the content folder, as collection entries named by slug.
 *
 * @param root The content folder.
 * @param labels The labels file.
 * @param publicDir The site's `public/` folder; by default the one beside `src/`.
 */
export const readProjects = (
  root: string,
  labels: Labels,
  publicDir = join(root, "..", "..", "public"),
): Entry<ProjectRecord>[] => {
  const dir = join(root, PROJECTS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(PROJECT_EXT))
    .toSorted()
    .map((f) => {
      const slug = f.slice(0, -PROJECT_EXT.length);
      return {
        id: slug,
        data: readProject(
          `${root}/${PROJECTS_DIR}/${f}`,
          slug,
          readFileSync(join(dir, f), "utf8"),
          labels,
          publicDir,
        ),
      };
    });
};
