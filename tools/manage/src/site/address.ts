// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Which page document an address of the site shows. A page's folder under the content folder is its
 * address, so `/lab/projects/coffee-table/` is `lab/projects/coffee-table/page.yaml` and Home is
 * `page.yaml`. A few pages sit at another address than their folder: a hosted post (`/blog/<slug>/`
 * is `blog/posts/<slug>/`), the client pages and an album's photo pages, which show their album.
 *
 * @module
 */

/** The name of every page's document. */
export const PAGE_FILE = "page.yaml";

/** Pages whose address isn't their folder, by address. */
const MOVED: Readonly<Record<string, string>> = {
  "studio/clients": "clients",
  "studio/clients/terms": "client-terms",
};

/** A hosted post's folder: the month it was posted in front of its address's name. */
const POST = /^\d{4}-\d{2}-(.+)$/;

/** The lists under /blog/ that are pages of their own, not hosted posts. */
const BLOG_LISTS = new Set(["explainers", "notes"]);

/**
 * An address's path, without its query, hash, host or the slashes at either end: `""` for Home.
 * A path that climbs out (`..`) or names a hidden part gives undefined.
 */
export const pathOf = (address: string): string | undefined => {
  let path: string;
  try {
    path = decodeURIComponent(new URL(address, "http://site.invalid").pathname);
  } catch {
    return undefined;
  }
  const parts = path.split("/").filter(Boolean);
  if (parts.some((p) => p.startsWith(".") || p.includes("\\"))) return undefined;
  return parts.join("/");
};

/**
 * The folder, under the content folder, of the page an address shows: `""` for Home, undefined for
 * an address that can't be a page. A hosted post's folder has its month in front of its name, so
 * the posts there are looked through: `posts` lists them.
 */
export const folderOf = (
  address: string,
  posts: () => readonly string[] = () => [],
): string | undefined => {
  const path = pathOf(address);
  if (path === undefined) return undefined;
  const moved = MOVED[path];
  if (moved !== undefined) return moved;
  const parts = path.split("/");
  if (parts[0] === "blog" && parts.length === 2 && !BLOG_LISTS.has(parts[1] as string)) {
    const name = parts[1] as string;
    const found = posts().find((f) => POST.exec(f)?.[1] === name);
    return `blog/posts/${found ?? name}`;
  }
  if (parts[0] === "studio" && parts[1] === "albums" && parts.length === 4)
    return parts.slice(0, 3).join("/");
  return path;
};

/** The address a page's folder is shown at: the other way from folderOf. */
export const addressOf = (folder: string): string => {
  const moved = Object.entries(MOVED).find(([, f]) => f === folder);
  const parts = folder.split("/").filter(Boolean);
  const path = moved
    ? moved[0]
    : parts[0] === "blog" && parts[1] === "posts" && parts.length === 3
      ? `blog/${POST.exec(parts[2] as string)?.[1] ?? parts[2]}`
      : parts.join("/");
  return path ? `/${path}/` : "/";
};

/** Whether a folder is a page of the site: not a template (`_example`) or anything inside one. */
export const isShown = (folder: string): boolean =>
  !folder.split("/").some((p) => p.startsWith("_"));

/** A page document's path under the content folder. */
export const pageFileOf = (folder: string): string =>
  folder ? `${folder}/${PAGE_FILE}` : PAGE_FILE;
