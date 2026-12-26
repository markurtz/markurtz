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
import { regionAt, regionsOf, type Outline } from "../../meta/geo.ts";
import { GEONAMES_CREDIT } from "../../meta/online.ts";
import { TOWN_KM } from "../../meta/places.ts";
import { readLocal, stampOf, writeLocal } from "../albums/local.ts";
import { waitingMove } from "../albums/migrate.ts";
import { type AppContext, checked, inFolders } from "../server.ts";
import { fill } from "./fill.ts";
import { type Path, pathOf } from "./history.ts";
import { accountSaved, placesDir } from "./service.ts";
import { tracksBeside } from "./track.ts";
import { PlaceSearch } from "./search.ts";

/** A UTC offset as a picture's zone holds it. */
const ZONE = /^(Z|[+-]\d{2}:\d{2})$/;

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
        const open = first && last && (first[0] !== last[0] || first[1] !== last[1]);
        return [open ? [...ring, first] : [...ring]];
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
  let outlines: Outline[] | undefined;
  /** The site's country outlines, read once. */
  const outlinesNow = (): Outline[] => {
    if (!outlines)
      try {
        outlines = JSON.parse(readFileSync(join(siteDir(), COUNTRIES), "utf8")) as Outline[];
      } catch {
        // A map with no outlines still places pictures; streets still show.
        outlines = [];
      }
    return outlines;
  };
  const dir = placesDir(ctx.localFile);
  const search = new PlaceSearch({
    regions: () => regionsOf(outlinesNow()),
    online: places.online,
    rememberFile: join(dir, "yours.json"),
  });
  places.locate = (name) => search.locate(name);
  places.outlines = outlinesNow;
  /** Whether the place service is on, and when it can be asked again if it is resting. */
  const onlineNow = () => {
    const own = readLocal(ctx.localFile).places;
    const state = places.online?.state() ?? "off";
    const resumes = places.online?.resumes();
    return {
      state,
      account: own?.account ?? null,
      off: own?.off === true,
      ...(resumes ? { resumes } : {}),
      credit: GEONAMES_CREDIT,
    };
  };
  return new Hono()
    .get(
      "/places/search",
      checked("query", z.object({ q: z.string().max(200), online: z.literal("1").optional() })),
      async (c) => {
        const { q, online } = c.req.valid("query");
        return c.json(await search.search(q, online === "1"));
      },
    )
    .get("/places/online", (c) => c.json(onlineNow()))
    .put(
      "/places/online",
      checked(
        "json",
        z.strictObject({
          account: z
            .string()
            .trim()
            .regex(/^[\w.@-]{0,64}$/)
            .nullable()
            .optional(),
          off: z.boolean().optional(),
        }),
      ),
      (c) => {
        const { account, off } = c.req.valid("json");
        // Saving now would make the settings file, and the old ones would never move.
        if (ctx.envFile !== undefined && waitingMove(ctx.envFile, ctx.localFile))
          throw new InputError(
            "the folder settings in .env haven't moved yet: plug in the folders they name, or move without them, first",
          );
        // Over the settings as they are read here: a file changed in between is refused.
        const stamp = stampOf(ctx.localFile);
        const settings = readLocal(ctx.localFile);
        const had = settings.places ?? {};
        const next = {
          ...(account === undefined
            ? had.account
              ? { account: had.account }
              : {}
            : account
              ? { account }
              : {}),
          ...((off ?? had.off) ? { off: true } : {}),
        };
        writeLocal({ ...settings, places: next }, stamp, ctx.localFile);
        // The answer below says the state as it is now, not as it was read a moment ago.
        accountSaved(ctx.localFile);
        return c.json(onlineNow());
      },
    )
    .get("/places/yours", (c) => c.json({ places: search.yours().slice(0, 12) }))
    .post(
      "/places/remember",
      checked(
        "json",
        z.strictObject({
          name: z.string().trim().min(1).max(200),
          lat: z.number().min(-90).max(90),
          lon: z.number().min(-180).max(180),
          // The rest of where it is, so the place comes back whole when it is picked again.
          town: z.string().max(200).optional(),
          state: z.string().max(200).optional(),
          country: z.string().max(200).optional(),
          countryCode: z
            .string()
            .regex(/^[A-Z]{2}$/, "a country code is two letters, such as AR")
            .optional(),
        }),
      ),
      (c) => {
        search.remember(c.req.valid("json"));
        return c.json({ ok: true });
      },
    )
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
        const p = c.req.valid("query");
        // The point's name from the place service, else the outline it is in, marked to be
        // asked again; and exiftool's town within 25 km, for its zone.
        const [at, town] = await Promise.all([places.nameAt(p), places.nearest(p)]);
        return c.json({
          name: at ?? null,
          town: town && (town.km ?? 0) <= TOWN_KM ? town : null,
          region: regionAt(outlinesNow(), p) ?? null,
        });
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
            // One file that doesn't read leaves the others' history to fill from, and is named.
            const { track, unread } = await tracks.readable(files);
            const found = await fill(
              tool,
              places,
              { kind, targets: asked, context: around, track, known: hand },
              job,
            );
            return { ...found, unread: unread.map((u) => u.problem) };
          },
          c.req.raw.signal,
        );
        return c.json(filled);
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
      countries ??= countriesOf(outlinesNow());
      c.header("Cache-Control", "max-age=86400");
      return c.json(countries);
    });
};
