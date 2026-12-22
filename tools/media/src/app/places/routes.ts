// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The places and times routes: finding a town by name or nearest a point, Fill places and Fill
 * in, the zone a place keeps, the location history from the Timeline file (as stays for the
 * timeline, as a path for the map), and the country outlines the map draws. None of them writes a file: what they find goes back as suggestions,
 * which the page collects as changes for the one review.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import { instant, offsetAt, offsetIn } from "../../meta/times.ts";
import { InputError } from "../../shared/job.ts";
import { siteDir } from "../../shared/site.ts";
import { readLocal } from "../albums/local.ts";
import { type AppContext, checked, inFolders } from "../server.ts";
import { fill } from "./fill.ts";
import { type History, historyOf, type Path, pathOf } from "./history.ts";
import { tracksBeside } from "./track.ts";

/** A UTC offset as a picture's zone holds it. */
const ZONE = /^(Z|[+-]\d{2}:\d{2})$/;

/** A country as the site keeps its outline: its name and its polygons' outer rings. */
interface Outline {
  readonly n: string;
  readonly p: readonly (readonly (readonly [number, number])[])[];
}

/** The site's country outlines as map data, each ring closed. */
export const countriesOf = (outlines: readonly Outline[]) => ({
  type: "FeatureCollection" as const,
  features: outlines.map((o) => ({
    type: "Feature" as const,
    properties: { name: o.n },
    geometry: {
      type: "MultiPolygon" as const,
      coordinates: o.p.map((ring) => {
        const first = ring[0];
        const last = ring.at(-1);
        const closed = first && last && (first[0] !== last[0] || first[1] !== last[1]);
        return [closed ? [...ring, first] : [...ring]];
      }),
    },
  })),
});

/** The country outlines' file in the site. */
export const COUNTRIES = "src/assets/map/countries.json";

/** A time as a picture keeps it, `YYYY-MM-DD HH:MM:SS`. */
const local = z.string().regex(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/);

/** An instant in a query, in ms. */
const MS = z
  .string()
  .regex(/^-?\d+$/)
  .transform(Number);

/** The places routes, by themselves, so the page's client knows their types. */
export const placesApiOf = (ctx: AppContext) => {
  const tracks = tracksBeside(ctx.localFile);
  const { tool, places } = ctx.scanner;
  /** The Timeline files the settings name. */
  const named = (): readonly string[] => readLocal(ctx.localFile).timeline;
  let countries: ReturnType<typeof countriesOf> | undefined;
  return new Hono()
    .get("/places/town", checked("query", z.object({ q: z.string().min(1) })), async (c) => {
      const town = await places.named(c.req.valid("query").q);
      return c.json(town?.at ? { town } : { town: null });
    })
    .get(
      "/places/near",
      checked(
        "query",
        z.object({
          lat: z.coerce.number().min(-90).max(90),
          lon: z.coerce.number().min(-180).max(180),
        }),
      ),
      async (c) => {
        const town = await places.nearest(c.req.valid("query"));
        return c.json({ town: town ?? null });
      },
    )
    .post(
      "/places/zones",
      checked(
        "json",
        z.strictObject({
          points: z
            .array(
              z.strictObject({
                lat: z.number().min(-90).max(90),
                lon: z.number().min(-180).max(180),
                taken: local,
                // The zone the picture has now: with it the moment is known, and the place's
                // zone is read at that moment, not at a wall time a fall-back may repeat. One the
                // picture holds in another form is read as no zone, for that point alone.
                zone: z.string().optional(),
              }),
            )
            .min(1),
        }),
      ),
      async (c) => {
        const found = await Promise.all(
          c.req.valid("json").points.map(async (p) => {
            const name = (await places.nearest(p))?.timeZone;
            if (!name) return { zone: null, name: null };
            const wall = p.taken.replace("T", " ");
            const zone = p.zone !== undefined && ZONE.test(p.zone) ? p.zone : undefined;
            return {
              zone: (zone ? offsetAt(name, instant(wall, zone)) : offsetIn(name, wall)) ?? null,
              name,
            };
          }),
        );
        // Each zone's name too: keeping the clock reading, its offset is read at the reading, and
        // keeping the moment, at the moment; across a change of daylight saving the two differ.
        return c.json({ zones: found.map((f) => f.zone), names: found.map((f) => f.name) });
      },
    )
    .post(
      "/places/fill",
      checked(
        "json",
        z.strictObject({
          kind: z.enum(["places", "all"]),
          targets: z.array(z.array(z.string()).min(1)).min(1),
          context: z.array(z.string()).optional(),
          known: z
            .array(z.strictObject({ file: z.string(), set: z.record(z.string(), z.string()) }))
            .optional(),
        }),
      ),
      async (c) => {
        const { kind, targets, context = [], known = [] } = c.req.valid("json");
        const own = (files: readonly string[]) => files.map((f) => inFolders(f, ctx.localFile));
        const asked = targets.map(own);
        const around = own(context);
        const hand = known.map((k) => ({ file: inFolders(k.file, ctx.localFile), set: k.set }));
        const n = asked.length;
        const title = `${kind === "places" ? "Fill places" : "Fill in"} for ${n} ${n === 1 ? "picture" : "pictures"}`;
        const filled = await ctx.jobs.run(
          title,
          async (job) => {
            const files = named();
            if (files.some((f) => !tracks.ready(f)))
              job.progress?.(0, 1, "Loading location history");
            const track = await tracks.all(files);
            return fill(
              tool,
              places,
              { kind, targets: asked, context: around, track, known: hand },
              job,
            );
          },
          c.req.raw.signal,
        );
        return c.json(filled);
      },
    )
    .get(
      "/places/history",
      checked("query", z.object({ from: z.coerce.number(), to: z.coerce.number() })),
      async (c) => {
        const { from, to } = c.req.valid("query");
        if (to < from) throw new InputError("a span ends after it starts");
        const files = named();
        const history: History = files.length
          ? await ctx.jobs.run(
              "Loading location history",
              async () => historyOf(await tracks.all(files), from, to, places),
              c.req.raw.signal,
            )
          : { stays: [], zones: [], left: 0 };
        return c.json({ timeline: files.length > 0, ...history });
      },
    )
    .get(
      "/places/path",
      checked("query", z.object({ from: MS.optional(), to: MS.optional() })),
      async (c) => {
        const { from, to } = c.req.valid("query");
        const files = named();
        const none: Path & { unread: string[] } = { points: [], zones: [], skipped: 0, unread: [] };
        // With no span it only says whether a Timeline file is named, without reading one.
        if (from === undefined || to === undefined || !files.length)
          return c.json({ timeline: files.length > 0, ...none });
        if (to < from) throw new InputError("a span ends after it starts");
        // One file that doesn't read leaves the path of the others, and is named.
        const path = await ctx.jobs.run(
          "Loading location history",
          async () => {
            const { track, unread } = await tracks.readable(files);
            return { ...pathOf(track, from, to), unread: unread.map((u) => u.problem) };
          },
          c.req.raw.signal,
        );
        return c.json({ timeline: true, ...path });
      },
    )
    .get("/places/countries", (c) => {
      if (!countries) {
        let outlines: Outline[];
        try {
          outlines = JSON.parse(readFileSync(join(siteDir(), COUNTRIES), "utf8")) as Outline[];
        } catch {
          // A map with no outlines still places pictures; streets still show.
          outlines = [];
        }
        countries = countriesOf(outlines);
      }
      c.header("Cache-Control", "max-age=86400");
      return c.json(countries);
    });
};
