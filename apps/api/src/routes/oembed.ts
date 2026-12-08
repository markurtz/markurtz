// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `GET /oembed?url=` (N-149): for the address of any Studio photo or film, a rich oEmbed answer
 * whose HTML is an iframe of that item's embed page, sized from content/media.yaml.
 *
 * @module
 */

import { Hono } from "hono";
import type { Config } from "../config.ts";
import type { Content } from "../content.ts";

/** The embed's width when the consumer sets no limit. */
const WIDTH = 960;

/** One oEmbed answer (oembed.com, version 1.0, type rich). */
export interface OEmbed {
  readonly version: "1.0";
  readonly type: "rich";
  readonly title: string;
  readonly author_name: string;
  readonly author_url: string;
  readonly provider_name: string;
  readonly provider_url: string;
  readonly html: string;
  readonly width: number;
  readonly height: number;
  readonly thumbnail_url?: string;
  readonly thumbnail_width?: number;
  readonly thumbnail_height?: number;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plain = (s: string): string =>
  s
    .replace(/\*\*/g, "")
    .replace(/⟦([^⟧]*)⟧/g, "$1")
    .replace(/\s?\[confirm[^\]]*\]/g, "");

/**
 * The oEmbed answer for an address, or null when it is not a Studio item.
 *
 * @param url The address asked about.
 * @param o maxwidth and maxheight from the request.
 */
export const oembedFor = (
  content: Content,
  config: Config,
  url: string,
  o: { maxwidth?: number; maxheight?: number } = {},
): OEmbed | null => {
  let path: string;
  try {
    const asked = new URL(url);
    const site = new URL(config.SITE_URL);
    if (asked.origin !== site.origin || !asked.pathname.startsWith(site.pathname)) return null;
    path = asked.pathname.slice(site.pathname.length);
  } catch {
    return null;
  }
  const m = /^studio\/([a-z0-9-]+)\/(film|[1-9]\d*)\/?$/.exec(path);
  if (!m) return null;
  const work = content.studio.find((s) => s.slug === m[1]);
  if (!work || work.yt) return null;
  const which = m[2] ?? "";
  let size: { width: number; height: number } | undefined;
  let thumb: string | undefined;
  let label: string;
  if (which === "film") {
    const film = work.film && content.media.films.find((f) => f.key === work.film?.key);
    if (!film) return null;
    size = film;
    label = "film";
    thumb = `${config.SITE_URL}media/og/${film.key}-poster.jpg`;
  } else {
    const key = work.photos[Number(which) - 1];
    const image = key ? content.media.images.find((i) => i.key === key) : undefined;
    if (!image || !key) return null;
    size = image;
    label = `photo ${which}`;
    thumb = `${config.SITE_URL}media/og/${key}.jpg`;
  }
  let width = Math.min(WIDTH, o.maxwidth ?? WIDTH);
  let height = Math.round((width * size.height) / size.width);
  if (o.maxheight && height > o.maxheight) {
    height = o.maxheight;
    width = Math.round((height * size.width) / size.height);
  }
  const title = `${plain(work.title)}, ${label}`;
  const src = `${config.SITE_URL}embed/studio/${work.slug}/${which}/`;
  return {
    version: "1.0",
    type: "rich",
    title,
    author_name: content.site.name,
    author_url: config.SITE_URL,
    provider_name: content.site.name,
    provider_url: config.SITE_URL,
    html: `<iframe src="${esc(src)}" width="${width}" height="${height}" style="border:0;max-width:100%" title="${esc(`${title} by ${content.site.name}`)}" loading="lazy" allowfullscreen></iframe>`,
    width,
    height,
    thumbnail_url: thumb,
    thumbnail_width: 1200,
    thumbnail_height: 630,
  };
};

/** A positive whole number from a query value, or undefined. */
const num = (v: string | undefined): number | undefined =>
  v && /^\d+$/.test(v) && Number(v) > 0 ? Number(v) : undefined;

/** The oEmbed route. */
export const oembed = (deps: { config: Config; content: Content }): Hono =>
  new Hono().get("/", (c) => {
    const format = c.req.query("format") ?? "json";
    if (format !== "json") return c.json({ error: "Only format=json is offered." }, 501);
    const maxwidth = num(c.req.query("maxwidth"));
    const maxheight = num(c.req.query("maxheight"));
    const answer = oembedFor(deps.content, deps.config, c.req.query("url") ?? "", {
      ...(maxwidth ? { maxwidth } : {}),
      ...(maxheight ? { maxheight } : {}),
    });
    if (!answer) return c.json({ error: "No embeddable photo or film at that address." }, 404);
    c.header("cache-control", "public, max-age=3600");
    return c.json(answer);
  });
