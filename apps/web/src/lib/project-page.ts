// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a Lab project's page shows of how to make it: which blocks it has, the labels for its craft,
 * level, file roles and licenses, its files by role and its facts as text.
 *
 * @module
 */

import {
  PROJECT_FILE_ROLES,
  type ProjectCraft,
  type ProjectFile,
  type ProjectFileRole,
  type ProjectLevel,
  type ProjectLicense,
  type ProjectMake,
} from "./content/schema";
import type { UiKey } from "../i18n/ui";

/** Each craft's label. */
export const CRAFT_KEY = {
  woodworking: "project.craft.woodworking",
  "3d-print": "project.craft.3d-print",
  metal: "project.craft.metal",
  electronics: "project.craft.electronics",
  mixed: "project.craft.mixed",
} as const satisfies Record<ProjectCraft, UiKey>;

/** Each level's label. */
export const LEVEL_KEY = {
  beginner: "project.level.beginner",
  intermediate: "project.level.intermediate",
  advanced: "project.level.advanced",
} as const satisfies Record<ProjectLevel, UiKey>;

/** Each file role's heading. */
export const ROLE_KEY = {
  plans: "project.role.plans",
  model: "project.role.model",
  print: "project.role.print",
  source: "project.role.source",
  cutlist: "project.role.cutlist",
  template: "project.role.template",
  bom: "project.role.bom",
  firmware: "project.role.firmware",
  other: "project.role.other",
} as const satisfies Record<ProjectFileRole, UiKey>;

/** Each license's label. */
export const LICENSE_KEY = {
  hardware: "project.license.hardware",
  software: "project.license.software",
  docs: "project.license.docs",
} as const satisfies Record<keyof ProjectLicense, UiKey>;

/**
 * Names as one line, the way the facts were written: "a, b and c", or "a; b; c" when a name holds a
 * comma of its own.
 *
 * @param names The names.
 */
export const listText = (names: readonly string[]): string => {
  if (names.some((n) => n.includes(","))) return names.join("; ");
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
};

/** Whether a project has written steps or materials with amounts: what the page's aids work on. */
export const hasAids = (m: ProjectMake): boolean =>
  m.sections.length > 0 || m.cuts.length > 0 || m.materials.some((x) => x.amount !== undefined);

/**
 * Whether the page shows a Make it block: steps, measured materials, a cut list, print settings or
 * files. A project with only named materials and tools keeps them in its facts.
 */
export const hasMake = (m: ProjectMake): boolean =>
  hasAids(m) || m.files.length > 0 || m.print !== undefined;

/** The files in the roles' order, each role once. */
export const filesByRole = (
  files: readonly ProjectFile[],
): { role: ProjectFileRole; files: ProjectFile[] }[] =>
  PROJECT_FILE_ROLES.flatMap((role) => {
    const of = files.filter((f) => f.role === role);
    return of.length > 0 ? [{ role, files: of }] : [];
  });

/**
 * A file's size as people read it: 820 KB, 2.4 MB.
 *
 * @param bytes The size in bytes.
 */
export const sizeText = (bytes: number): string => {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${Math.round(bytes / 100_000) / 10} MB`;
};

/** The outside sizes in the order makers give them: length, width, depth, height. */
export const dimsOf = (m: ProjectMake): string[] =>
  m.dims
    ? [m.dims.length, m.dims.width, m.dims.depth, m.dims.height].filter(
        (d): d is string => d !== undefined,
      )
    : [];
