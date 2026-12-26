// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's side of an entry's life: what a page's life holds, + New's form, and making,
 * copying, renaming and taking away, at /_manage/api/site.
 *
 * @module
 */

import type {
  DeletePlan,
  FromFolder,
  Life,
  Made,
  Making,
  NewForm,
  RenamePlan,
} from "../../life.ts";
import { SITE_API } from "../api.ts";

export type {
  Choices,
  DeletePlan,
  FromFolder,
  Life,
  Made,
  NewForm,
  PlannedChange,
  RenamePlan,
  PictureUse,
  Use,
} from "../../life.ts";

/** A call's answer, or why it failed, as the server said it. */
export type Answer<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly message: string;
      readonly status: number;
      readonly body?: unknown;
    };

/** Calls one of the routes, giving its answer or the reason it failed. */
const ask = async <T>(path: string, init?: RequestInit): Promise<Answer<T>> => {
  let res: Response;
  try {
    res = await fetch(`${SITE_API}${path}`, {
      ...init,
      ...(init?.body === undefined ? {} : { headers: { "Content-Type": "application/json" } }),
    });
  } catch (e) {
    // The tool stopped, or the network gone: an answer like any other refusal, with no status,
    // so every caller's "not ok" says why and lets go of what it was doing.
    return { ok: false, message: (e as Error).message, status: 0 };
  }
  const body: unknown = await res.json().catch(() => undefined);
  if (res.ok) return { ok: true, value: body as T };
  const error = (body as { error?: unknown } | undefined)?.error;
  return {
    ok: false,
    // A server that gives no reason is named by its status.
    message: typeof error === "string" ? error : res.statusText || String(res.status),
    status: res.status,
    body,
  };
};

const query = (params: Record<string, string>): string => `?${new URLSearchParams(params)}`;

const post = <T>(path: string, body: unknown): Promise<Answer<T>> =>
  ask<T>(path, { method: "POST", body: JSON.stringify(body) });

/**
 * What a page's life holds.
 *
 * @param version The page's file as last read (its stamp): a changed file is asked for anew.
 */
export const readLife = (address: string, version = ""): Promise<Answer<Life>> => {
  // The parts of one screen that ask together (the page's steps, its details, where it is used)
  // share one read; the next to ask reads anew.
  const key = `${address}\n${version}`;
  const going = lifeReads.get(key);
  if (going) return going;
  const mine = ask<Life>(`/life${query({ address, version })}`).finally(() =>
    lifeReads.delete(key),
  );
  lifeReads.set(key, mine);
  return mine;
};

/** The reads of a page's life on their way, by the page and its version. */
const lifeReads = new Map<string, Promise<Answer<Life>>>();

export const readNewForm = (kind: string): Promise<Answer<NewForm>> =>
  ask(`/new${query({ kind })}`);

export const makeEntry = (making: Making): Promise<Answer<Made>> => post("/new", making);

/** What a new album's folder says: its pictures, dates, cameras and place. */
export const readFromFolder = (path: string): Promise<Answer<FromFolder>> =>
  post("/new/folder", { path });

export const copyEntry = (address: string, title: string): Promise<Answer<Made>> =>
  post("/duplicate", { address, title });

export const planRename = (address: string, slug: string): Promise<Answer<RenamePlan>> =>
  ask(`/rename${query({ address, slug })}`);

/** Renames after its plan; a file changed since gives the plan as it is now (409). */
export const rename = (address: string, slug: string, stamp: string): Promise<Answer<RenamePlan>> =>
  post("/rename", { address, slug, stamp });

export const planDelete = (address: string): Promise<Answer<DeletePlan>> =>
  ask(`/delete${query({ address })}`);

/** Takes an entry away after its plan; a file changed since gives the plan as it is now (409). */
export const remove = (address: string, stamp: string): Promise<Answer<DeletePlan>> =>
  post("/delete", { address, stamp });

export const copyRow = (address: string, stamp: string, row: number): Promise<Answer<unknown>> =>
  post("/row/duplicate", { address, stamp, row });

/** Where a step that moves the page is taking the site, kept across the dev site's reload. */
const GOING_KEY = "manage:going";

/** How long a step's way on is kept: a reload it sets off comes well inside it. */
export const GOING_MS = 60_000;

/**
 * Notes where a step will take the site, before it changes any file: the dev site reloads as the
 * files change, and the reload can come before the step's answer, which goes nowhere then.
 */
export const goingTo = (address: string, now: number = Date.now()): void => {
  try {
    sessionStorage.setItem(GOING_KEY, JSON.stringify({ address, at: now }));
  } catch {
    // Storage full or switched off: the step runs, and its answer takes the site there.
  }
};

/** Forgets where a step was going: it failed, or it got there. */
export const notGoing = (): void => {
  try {
    sessionStorage.removeItem(GOING_KEY);
  } catch {
    // Nothing to forget where nothing can be kept.
  }
};

/** The note a step left, or nothing where it can't be read. */
const going = (): { address?: unknown; at?: unknown } | undefined => {
  try {
    const kept = sessionStorage.getItem(GOING_KEY);
    return kept === null ? undefined : ((JSON.parse(kept) ?? {}) as { address?: unknown });
  } catch {
    return {};
  }
};

/**
 * Takes the site to an address; the panel opens there again on its own. The note stays until that
 * page loads, since the dev site's reload can still come after this and win over it.
 */
export const goTo = (address: string, now: number = Date.now()): void => {
  goingTo(address, now);
  globalThis.location.assign(address);
};

/**
 * On a page's load, goes on to where a step was taking the site when a reload cut it short, and
 * forgets the note once the site is there or the note is stale.
 *
 * @returns Whether it goes on.
 */
export const goOn = (now: number = Date.now()): boolean => {
  const kept = going();
  if (!kept) return false;
  const { address, at } = kept;
  const fresh = typeof address === "string" && typeof at === "number" && now - at <= GOING_MS;
  if (!fresh || address === globalThis.location.pathname) {
    notGoing();
    return false;
  }
  globalThis.location.assign(address);
  return true;
};
