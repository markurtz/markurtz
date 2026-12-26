// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a facts form needs beyond the site's rules: each key's name, a line on what it takes, the
 * keys whose words are Markdown, and the keys the form leaves to another screen. By kind, with
 * `*` for a key every kind names the same way. A key with no hint is named from the key itself.
 *
 * @module
 */

import type { FieldType } from "./spec.ts";

/** What the form takes from a hint. */
export interface Hint {
  readonly label?: string;
  readonly help?: string;
  /** Drawn as this, rather than as its rule says. */
  readonly type?: FieldType;
  /** Left to another screen. */
  readonly hidden?: true;
  /** Words typed that are a whole number name a file of the page's own. */
  readonly fileOr?: true;
}

/** The hints, by kind and then by key (`build.status` for a group's own key). */
export const HINTS: Readonly<Record<string, Readonly<Record<string, Hint>>>> = {
  "*": {
    // Its help is what the kind's rule takes: a day, or a month or a year until the day is known.
    date: { label: "Date" },
    until: { label: "Until", help: "When it ended, for a span. Leave it empty for one date." },
    tags: { label: "Tags" },
    priority: { label: "Priority" },
    org: { label: "Organization" },
    venue: { label: "Venue" },
    yt: { label: "YouTube video", help: "The video's id, such as npcT5VO6YOA." },
    gear: { label: "Gear", help: "Picked from Toolkit, which links to each." },
    status: { label: "Status" },
    kind: { label: "Kind" },
    url: { label: "Link" },
    "link.label": { label: "Link words" },
    "link.url": { label: "Web address" },
    read: { label: "Minutes to read" },
    section: { label: "Section" },
    sub: { label: "Subsection" },
    list: { label: "Also listed in" },
    steps: { hidden: true },
  },
  experience: {
    school: { label: "A school", help: "Listed under Education rather than Experience." },
    titles: { label: "Titles", type: "titles", help: "Each title held there, newest first." },
    bullets: { label: "What I did", help: "One line each." },
    built: { label: "What I built there" },
  },
  software: {
    repo: { label: "Repository" },
    owner: { label: "Account", help: "For one with no repository: the account it was made under." },
    role: { label: "Role" },
    lang: { label: "Language" },
    stars: { label: "Stars" },
    closed: { label: "Closed source", help: "The card links to Link, or nowhere." },
  },
  research: {
    authors: { label: "Authors", help: "As printed. Bold yours with **M. Kurtz**." },
    cites: { label: "Citations" },
    links: { label: "Links", help: "Each link's label, then a web address or a file's number." },
    result: { label: "What came of it" },
  },
  talk: {
    img: { label: "Picture", help: "Shown until there is a recording.", type: "picture" },
    event: { label: "Event link" },
    eventKind: { label: "The event link is" },
  },
  project: {
    type: { label: "Type" },
    build: { label: "Build" },
    design: { label: "Design" },
    code: { label: "Code" },
    "build.status": { label: "Badge" },
    "build.materials": { label: "Materials" },
    "build.time": { label: "Time" },
    "build.dims": { label: "Size" },
    "build.cost": { label: "Cost" },
    "build.link": { label: "Link" },
    "design.status": { label: "Badge" },
    "design.plans": {
      label: "Plans",
      type: "text",
      fileOr: true,
      help: "soon, a web address, or a file's number.",
    },
    "design.files": { label: "Files" },
    "design.link": { label: "Link" },
    "code.status": { label: "Badge" },
    "code.link": { label: "Link" },
  },
  recipe: {
    course: { label: "Course" },
    group: { label: "Group" },
    video: { label: "Video" },
  },
  experiment: {
    question: { label: "Question", help: "One line: what I wanted to know." },
    setup: { label: "Setup", type: "markdown", help: "What I tried." },
    result: { label: "Result", type: "markdown", help: "What happened." },
    related: { label: "Related pages" },
  },
  album: {
    region: { label: "Region" },
    place: { label: "Place" },
    area: { label: "Area" },
    when: { label: "Dates as shown", help: "When the dates alone can't say it." },
    camera: { label: "Cameras" },
    lenses: { label: "Lenses" },
    editor: { label: "Edited in" },
    manyTrips: { label: "Several trips" },
  },
  post: {
    img: { label: "Picture", type: "picture" },
    org: {
      label: "Written at",
      help: "Only when its date picks the wrong job. Left empty, a Professional post goes to the job its date falls in.",
    },

    "first ran": {
      label: "First ran",
      help: "Where it first ran, as a Markdown link: [Medium](https://…).",
    },
  },
  external: {
    source: { label: "Published in" },
    archived: { label: "No copy online", help: "Listed with no link and an Archived label." },
    img: { label: "Picture" },
    org: {
      label: "Written at",
      help: "Only when its date picks the wrong job. Left empty, a Professional post goes to the job its date falls in.",
    },
  },
  toolkit: { updated: { label: "Updated", help: "Shown under the title, such as December 2026." } },
  colophon: {
    faces: { label: "Typefaces", help: "Each one's token, its name and what it sets." },
    swatches: { label: "Colors", help: "Each one's name and its value." },
    build: { label: "Built with", help: "What it does, the tool, its icon and its address." },
  },
  privacy: { collected: { label: "What the site keeps", help: "Each thing, why, and how long." } },
  accessibility: {
    reviewed: { label: "Reviewed", help: "Shown under the title." },
    target: { label: "Standard" },
    testing: { label: "How it's tested", help: "One line each." },
    limitations: { label: "Known limits", help: "One line each." },
    report: { label: "How to report a problem", type: "markdown" },
    issue: { label: "Report button" },
  },
};

/** A key's name when no hint gives one: `manyTrips` reads "Many trips". */
export const keyName = (key: string): string => {
  const last = key.split(".").at(-1) ?? key;
  const words = last.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
