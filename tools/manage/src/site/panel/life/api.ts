// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's side of an entry's life: what a page's life holds, + New's form, and making,
 * copying, renaming and taking away, at /_manage/api/site.
 *
 * @module
 */

import type { DeletePlan, Life, Made, Making, NewForm, RenamePlan } from "../../life.ts";
import { SITE_API } from "../api.ts";

export type {
  Choices,
  DeletePlan,
  Life,
  Made,
  NewForm,
  PlannedChange,
  RenamePlan,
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
  const res = await fetch(`${SITE_API}${path}`, {
    ...init,
    ...(init?.body === undefined ? {} : { headers: { "Content-Type": "application/json" } }),
  });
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
export const readLife = (address: string, version = ""): Promise<Answer<Life>> =>
  ask(`/life${query({ address, version })}`);

export const readNewForm = (kind: string): Promise<Answer<NewForm>> =>
  ask(`/new${query({ kind })}`);

export const makeEntry = (making: Making): Promise<Answer<Made>> => post("/new", making);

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

/** Takes the site to an address; the panel opens there again on its own. */
export const goTo = (address: string): void => globalThis.location.assign(address);
