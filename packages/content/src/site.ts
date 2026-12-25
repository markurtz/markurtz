// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `site.yaml`: the settings pages share. `labels` are the only values a kind's facts and tags may
 * take, by kind and list, each list in its order and, where pages show a value in other words, as
 * `value: words`. `filters` are each list page's filter groups, by kind: the group's name, how a
 * chosen value reads as a chip, and the values it offers in order, each with its words. `weights`
 * are grams in one US cup, by ingredient, for recipes' metric switch.
 *
 * @module
 */

import { z } from "zod";

/** The file's name, at the top of the content folder. */
export const SITE_NAME = "site.yaml";

const text = z.string().trim().min(1);

/** A list of labels as written: values in order, or `value: words` where pages show other words. */
const labelList = z.union([
  z.array(text).refine((list) => new Set(list).size === list.length, {
    error: (i) => {
      const list = i.input as string[];
      return `"${String(list.find((v, n) => list.indexOf(v) !== n))}" is listed twice`;
    },
  }),
  z.record(text, text),
]);

/** A list of labels, read: its values in order, and the words pages show for each. */
export interface LabelList {
  readonly values: readonly string[];
  /** The words for each value; a value with none shows as itself. */
  readonly words: Readonly<Record<string, string>>;
}

/** A list as written, read. */
const readList = (list: z.output<typeof labelList>): LabelList =>
  Array.isArray(list) ? { values: list, words: {} } : { values: Object.keys(list), words: list };

/** One filter group of a list page. */
const filterSchema = z.strictObject({
  /** Its heading in the Filters panel, such as Language. */
  name: text,
  /** How a chosen value reads as a chip, with `{value}`, such as "Built at {value}". */
  chip: text.optional(),
  /**
   * The values it offers, in order, each with the words it shows; a group of values the entries
   * give themselves (such as where each was made) lists none.
   */
  values: labelList.optional(),
});

/** One filter group of a list page, read. */
export interface Filter {
  readonly name: string;
  readonly chip?: string | undefined;
  readonly values: LabelList;
}

/** The file as written. */
export const siteSchema = z.strictObject({
  /** Each kind's lists, by kind, then by list. */
  labels: z.record(text, z.union([labelList, z.record(text, labelList)])),
  /** Each list page's filter groups, by kind, then by the group's name in the address. */
  filters: z.record(text, z.record(text, filterSchema)).default({}),
  /** Grams in one US cup, by ingredient. */
  weights: z.record(text, z.number().positive()).default({}),
});

/** The settings, read. */
export interface Site {
  /** A list by its path, such as `software.lang`, or `orgs` for a list kept for every kind. */
  readonly labels: ReadonlyMap<string, LabelList>;
  /** A kind's filter groups, in order, by the group's name in the address. */
  readonly filters: ReadonlyMap<string, ReadonlyMap<string, Filter>>;
  readonly weights: Readonly<Record<string, number>>;
}

/**
 * The settings from `site.yaml` as YAML gives them.
 *
 * @throws A ZodError naming each key that is wrong.
 */
export const readSite = (raw: unknown): Site => {
  const file = siteSchema.parse(raw);
  const labels = new Map<string, LabelList>();
  for (const [kind, lists] of Object.entries(file.labels)) {
    const direct = labelList.safeParse(lists);
    if (direct.success) labels.set(kind, readList(direct.data));
    else
      for (const [name, list] of Object.entries(
        lists as Record<string, z.output<typeof labelList>>,
      ))
        labels.set(`${kind}.${name}`, readList(list));
  }
  const filters = new Map(
    Object.entries(file.filters).map(([kind, groups]) => [
      kind,
      new Map(
        Object.entries(groups).map(([param, g]): [string, Filter] => [
          param,
          { name: g.name, chip: g.chip, values: readList(g.values ?? []) },
        ]),
      ),
    ]),
  );
  return { labels, filters, weights: file.weights };
};

/** A list's values, or none for a list the file doesn't have. */
export const valuesOf = (site: Site, path: string): readonly string[] =>
  site.labels.get(path)?.values ?? [];

/** The words a page shows for a label: its own words, or the value itself. */
export const wordsOf = (site: Site, path: string, value: string): string => {
  const words = site.labels.get(path)?.words;
  return words && Object.hasOwn(words, value) ? (words[value] as string) : value;
};
