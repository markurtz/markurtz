// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word the Toolkit gear editor shows, in one place.
 *
 * @module
 */

export const GEAR_WORDS = {
  name: "Kind of gear",
  unnamed: "No name yet",
  summary: "Summary",
  summaryHelp: "One line under its name on Toolkit",
  hidden: "Hidden",
  hiddenHelp: "Kept in the file, off the page",
  groups: "In use",
  group: "Group",
  groupName: "Group name",
  addGroup: "Add a group",
  past: "No longer used",
  thing: "Name",
  why: "Why, if worth saying",
  addThing: "Add a thing",
  alsoNamed: "Photos also name it",
  needed: "Needs words.",
  groupEmpty: "A group needs at least one thing, unless the row is hidden.",
  groupTwice: "Two groups have this name.",
  groupNumber: "A group's name can't be a number alone: add a word.",
  refused: "Not saved:",
  fromPictures: "A camera or lens a picture names joins here from its file; the why is yours.",
  more: (name: string): string => `${name}: more`,
} as const;

/** "Canon bodies, line 2", for a thing's own controls. */
export const thingName = (list: string, n: number): string => `${list}, line ${n + 1}`;
