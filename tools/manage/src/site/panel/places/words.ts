// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The words of the place picker, a place's line, the mini map and the time fields. Every new
 * word is listed in the lane's panel-text for Mark's OK.
 *
 * @module
 */

/** How a place came to be, as its line's hover says it. */
export const SOURCE_WORDS = {
  file: "From GPS in the file",
  track: "From your track",
  you: "Set by you",
  guess: "Best guess",
} as const;

/** The place picker, a place's line and the mini map. */
export const PICK_WORDS = {
  place: "Place",
  pictures: (n: number): string => `${n} ${n === 1 ? "picture" : "pictures"}`,
  search: "Search places, or paste lat, lon",
  results: "Places found",
  inAlbum: "In this album",
  yours: "Used before",
  now: "Now:",
  nowMany: (n: number, placed: number): string =>
    placed ? `Now: ${placed} of ${n} have a place` : `Now: none of ${n} have a place`,
  use: (name: string): string => `Use “${name}”`,
  useHint: "A name of your own, at the pin on the map",
  point: "Point",
  region: "Country or region",
  named: "Named place",
  town: "Town",
  usedBefore: "Used before",
  looking: "Looking…",
  offline: "Offline: showing places on this Mac",
  limit: (at: string): string => `Online lookups resume at ${at}`,
  off: "Online lookups are off",
  notOnEarth: "That is not a place on Earth.",
  replace: "Replace this picture's GPS",
  replaceMany: (n: number): string =>
    n === 1
      ? "Replace the GPS of the picture that has its own"
      : `Replace the GPS of the ${n} pictures that have their own`,
  replaceTip:
    "Off: a picture with its own GPS point keeps it and takes only the place's name. On: it moves to the place's point.",
  keeps: (names: string, more: number): string =>
    `Keeps its own GPS: ${names}${more ? `, +${more}` : ""}`,
  cancel: "Cancel",
  set: "Set place",
  clear: "Clear place",
  clearTip: "Takes the place's name off; a picture keeps its own GPS point.",
  cleared: (n: number): string => `Place taken off ${n} ${n === 1 ? "picture" : "pictures"}`,
  mapLabel: "Map of the place",
  mapHelp: "Click the map or drag the pin to move the point.",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  noMap: "The map can't be drawn here.",
  placeSet: (name: string, n: number): string =>
    `Place ${name}: ${n} ${n === 1 ? "picture" : "pictures"}`,
  acceptGuesses: (n: number): string => `Accept ${n} ${n === 1 ? "guess" : "guesses"}`,
  accepted: (n: number): string => `${n} ${n === 1 ? "guess" : "guesses"} accepted`,
  onlineName: "Place names",
  online: "Look places up online",
  onlineTip:
    "When on, the place picker and place names send a picture's rounded point, or the words you type, to GeoNames, with your account name. Nothing else about the picture is sent.",
  account: "GeoNames account name",
  accountHint: "Your free account at geonames.org",
  noAccount: "Add an account name to look places up online.",
} as const;

/** The time fields of one picture. */
export const TIME_FIELD_WORDS = {
  time: "Time",
  date: "Date",
  clock: "Time of day",
  zone: "Zone",
  zoneHint: "−03:00",
  nudge: (by: string): string => `Move ${by}`,
  badZone: "Write an offset such as −03:00.",
  badDate: "Pick a date.",
  badClock: "Write a time such as 13:05.",
  nudges: "Move the time",
  set: (name: string): string => `Time set for ${name}`,
} as const;
