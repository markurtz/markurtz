// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album column's routes on the stand-in server: the local settings, the album's page, its
 * Sync's preview in four lists, making, renaming, switching and deleting albums, links, and the
 * one route that runs a kept preview.
 *
 * @module
 */

import type { Local } from "../../src/app/albums/local.ts";
import type { AlbumSync } from "../../src/app/sync/plan.ts";
import { ANT, type Call, type Routes } from "./page.ts";

/** The trip folder's settings: the album with its two folders. */
export const LOCAL: Local = {
  albums: {
    [ANT]: [
      { path: "/pics/trip", skip: [] },
      { path: "/drive/trip", select: "3+ stars", skip: ["x.jpg"] },
    ],
  },
  timeline: [],
};

/** The trip album's Sync: one to send, one to update, one leaving, and what stays and why. */
export const SYNC: AlbumSync = {
  album: ANT,
  host: "R2",
  send: [
    { name: "d.jpg", file: "/pics/trip/d.jpg", outcome: "new" },
    { name: "h.jpg", file: "/pics/trip/h.jpg", outcome: "new", held: ["no alt text"] },
  ],
  update: [
    { name: "b.jpg", file: "/pics/trip/b.jpg", outcome: "renamed", was: "old.jpg", live: true },
  ],
  remove: [{ name: "IMG_9.jpg", outcome: "leaving", entry: "9" }],
  writeBack: [],
  parts: [
    {
      kind: "item",
      path: ANT,
      folder: "/pics/trip",
      makes: ANT,
      rule: "4+ stars",
      counts: { new: 1 },
      leftOut: 1,
      kept: ["c.jpg: no alt text"],
      gaps: { "c.jpg": ["alt"] },
      unreleased: { "e.jpg": ["Ana"] },
      newTags: ["what|Ice"],
      newGear: ["Canon EOS R8"],
      albumFacts: {},
      blocked: "release",
    },
    {
      kind: "gallery",
      path: "studio/clients/lee",
      folder: "/pics/trip/party",
      rule: "every picture",
      counts: {},
      kept: [],
      details: false,
      zip: false,
      noZip: false,
    },
  ],
  offline: ["/drive/trip"],
};

/** The folders inside a folder: two levels, one attached by itself to a client gallery. */
export const TREE = (path: string) => ({
  path,
  files: 2,
  subfolders: [
    { path: "Day 2", files: 5 },
    { path: "Day 2/Rejects", files: 1 },
    { path: "Lee", files: 4, attached: ["studio/clients/lee"] },
    { path: "RAW", files: 6 },
  ],
});

/** A kept preview's answer. */
const kept = (id: string, title: string, more: Record<string, unknown>) => ({
  id,
  title,
  dev: false,
  ...more,
});

/** The album column's routes, added to the window's. */
export const albumColumnRoutes = (routes: Routes): void => {
  let local = LOCAL;
  Object.assign(routes, {
    "GET /local": () => [200, { local, stamp: "s1" }],
    "PUT /local": ({ body }: Call) => {
      local = (body as { local: Local }).local;
      return [200, { local, stamp: "s2" }];
    },
    "POST /pick-folders": () => [200, { paths: ["/pics/new"] }],
    "GET /albums/tree": ({ query }: Call) => [200, TREE(query["path"] as string)],
    "GET /item": () => [
      200,
      {
        item: { path: ANT, facts: { moment: "Ice and light" }, summary: "moment", cover: 1 },
        history: [],
      },
    ],
    "GET /albums/kinds": () => [200, ["gallery", "album", "project", "recipe"]],
    "GET /albums/project-types": () => [200, ["woodworking", "electronics"]],
    "POST /album-sync/preview": () => [200, kept("c1", "Sync antarctica", { sync: SYNC })],
    "POST /albums/new": ({ body }: Call) => {
      const b = body as { title: string; kind: string; folders: { path: string }[] };
      const at = { gallery: "studio/clients", project: "lab/projects" }[b.kind] ?? "studio/albums";
      if (b.kind !== "project" && !b.folders.length)
        return [400, { error: "a new album needs the folder its files are in" }];
      return [
        200,
        kept("c2", `New ${b.kind}`, {
          made: {
            path: `${at}/${b.title.toLowerCase()}`,
            kind: b.kind,
            draft: b.kind !== "gallery",
            folders: b.folders.map((f) => f.path),
          },
        }),
      ];
    },
    "POST /albums/rename": () => [
      200,
      kept("c3", "Rename", {
        changed: { path: "studio/albums/ice", notes: ["renamed from antarctica"] },
      }),
    ],
    "POST /albums/switch": () => [200, kept("c4", "Switch", { changed: { notes: [] } })],
    "POST /albums/delete": ({ body }: Call) => [
      200,
      kept("c5", "Delete", {
        deleted: {
          path: (body as { id: string }).id,
          files: ["src/content/media/x.yaml", "src/content/studio/albums/antarctica/"],
          own: ["body.md", "page.yaml"],
          hosted: 2,
          links: [],
          folders: ["/pics/trip"],
        },
      }),
    ],
    "POST /albums/details": () => [
      200,
      kept("c6", "Change", { changed: { notes: ["title: Ice"] } }),
    ],
    "GET /links": () => [
      200,
      [
        {
          gallery: "lee",
          id: "l1",
          download: true,
          made: "2026-12-10T00:00:00Z",
          state: "live",
          note: "for Lee",
          url: "http://x/#t",
          shares: [{ id: "s", download: false, photos: 2, made: "x" }],
        },
        {
          gallery: "lee",
          id: "l2",
          download: false,
          made: "2026-12-01T00:00:00Z",
          state: "revoked",
          shares: [],
        },
      ],
    ],
    "POST /links/new": () => [200, kept("c7", "New link", { link: { id: "" } })],
    "POST /links/revoke": () => [200, kept("c8", "Revoke", { link: {} })],
    "POST /hosts/check": () => [
      200,
      kept("c9", "Check", {
        check: { host: "R2", checked: 1, missing: [{}], strays: ["s"], unknown: "no git" },
      }),
    ],
    "POST /hosts/fill": () => [
      200,
      kept("c10", "Fill", { filled: { items: [{ path: ANT, added: ["01 a.jpg: pin"] }] } }),
    ],
  });
  for (let i = 1; i <= 10; i += 1) routes[`POST /cloud/c${i}/run`] = () => [200, { done: {} }];
};

/** Whether the page ran a kept preview. */
export const ran = (calls: readonly Call[], id: string): boolean =>
  calls.some((c) => c.path === `/cloud/${id}/run`);
