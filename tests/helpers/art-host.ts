// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The art runtime in a real browser (art-scripts map, artHost): its scripts loaded in the order
// the site loads them, its pictures as text, and a host on the page for a picture to draw in.

/** The runtime's globals, as the scripts set them. */
export interface ArtWindow {
  Field2: { build: (vb: number[], S: unknown, o: Record<string, unknown>) => string; TH: number };
  SUBJ: Record<string, string>;
  ArtMotion: {
    rig: (svg: SVGSVGElement, name: string) => Rig;
    toSvg: (text: string, view: string) => SVGSVGElement;
    pose: (r: Rig, p: number, id: string, k?: number, md?: string, once?: boolean) => void;
    LOOPS: Record<string, { id: string }[]>;
    PICK: Record<string, string>;
    HEAD_PICK: Record<string, string>;
    WEB_STROKE: { v: unknown };
    restyle: (st: unknown) => void;
  };
  PageArt?: {
    init: (root?: ParentNode) => void;
    mount: (el: HTMLElement, k: string) => Stage;
    MOTIF: Record<string, string>;
    GROUPS: { n: string; ks: string[] }[];
    LOOP: number;
    _test: (t: number | null) => [string, number][];
  };
  __pageArtTest?: (t: number | null) => [string, number][];
}

/** A rigged picture (only what tests read). */
export interface Rig {
  readonly parts: { wrap: SVGGElement }[];
  readonly kind: string;
  /** The loop it last posed, after any fallback to the subject's first. */
  readonly var: string;
  lastSig: string;
}

/** One page-art stage (only what tests read). */
export interface Stage {
  readonly k: string;
  readonly svg: SVGSVGElement;
  readonly T: Record<string, number | number[]>;
}

/** The window, with the runtime's globals. */
export const art = (): ArtWindow => window as unknown as ArtWindow;

/** Every art picture in src/assets/art, as text, by its path from that folder (`heroes/home.svg`). */
export const PICTURES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../src/assets/art/{heroes,covers,edge}/*.svg", {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  ).map(([path, text]) => [path.replace(/^.*\/art\//, ""), text]),
);

/** The subjects with a script, from src/scripts/art/subj. */
export const SUBJECTS: readonly string[] = Object.keys(
  import.meta.glob("../../src/scripts/art/subj/*.js"),
)
  .map((f) => f.replace(/^.*art-(.+)\.js$/, "$1"))
  .toSorted();

/** The art runtime's classic scripts, loaded the way src/scripts/art/index.ts loads them. */
const RUNTIME = import.meta.glob("../../src/scripts/art/*.js");

/** Runs one of the art runtime's scripts, which set their globals on window. */
export const loadRuntime = async (
  name: "art-field2" | "art-motion" | "art-page",
): Promise<void> => {
  await RUNTIME[`../../src/scripts/art/${name}.js`]?.();
};

/** Loads the field and every subject's script (what the page-art runtime needs first). */
export const loadSubjects = async (): Promise<void> => {
  await loadRuntime("art-field2");
  await Promise.all(
    Object.values(import.meta.glob("../../src/scripts/art/subj/*.js")).map(async (load) => load()),
  );
};

/** A host element on the page, sized like a page top or a card. */
export const artHost = (
  attrs: Record<string, string> = {},
  width = 960,
  height = 480,
): HTMLElement => {
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  host.style.height = `${height}px`;
  for (const [k, v] of Object.entries(attrs)) host.setAttribute(k, v);
  document.body.append(host);
  return host;
};
