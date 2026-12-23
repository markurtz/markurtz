// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Where the page finds a file's thumbnail, a film, and a cloud copy's thumbnail; how it reads an
// answer, and what it rereads after a write.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, test } from "vitest";
import {
  answer,
  cloudThumbUrl,
  filmUrl,
  thumbUrl,
  useNews,
  useReread,
  useSetDev,
} from "../../../src/page/api.ts";
import { fakeBrowser, tidyPage } from "../../helpers/page.ts";

describe("addresses", { tags: ["smoke"] }, () => {
  test("carry the file or the cloud copy in the query", () => {
    expect(thumbUrl("/pics/a b.jpg", "thumb")).toBe(
      "/_manage/api/thumb?file=%2Fpics%2Fa+b.jpg&size=thumb",
    );
    expect(filmUrl("/pics/clip.mov")).toBe("/_manage/api/film?file=%2Fpics%2Fclip.mov");
    expect(cloudThumbUrl({ album: "studio/albums/x", entry: "3" })).toBe(
      "/_manage/api/albums/thumb?album=studio%2Falbums%2Fx&entry=3",
    );
  });
});

/** A response with this text. */
const reply = (ok: boolean, text: string) =>
  Promise.resolve({
    ok,
    json: () => Promise.resolve(JSON.parse(text)),
    text: () => Promise.resolve(text),
  });

/** A query cache holding a few keys. */
const client = (): QueryClient => {
  const queries = new QueryClient();
  for (const key of ["albums", "faces", "history", "links", "mode", "local", "changes", "other"])
    queries.setQueryData([key], key);
  return queries;
};
const stale = (queries: QueryClient): string[] =>
  queries
    .getQueryCache()
    .findAll()
    .filter((q) => q.state.isInvalidated)
    .map((q) => String(q.queryKey[0]))
    .toSorted();
const wrap = (queries: QueryClient) => (props: { readonly children: ReactNode }) =>
  createElement(QueryClientProvider, { client: queries }, props.children);

describe("answer", { tags: ["smoke"] }, () => {
  test("gives the body, or the server's error", async () => {
    await expect(answer(reply(true, '{"a":1}'))).resolves.toEqual({ a: 1 });
    await expect(answer(reply(false, '{"error":"no such album"}'))).rejects.toThrow(
      "no such album",
    );
    await expect(answer(reply(false, '{"error":3}'))).rejects.toThrow('{"error":3}');
  });

  test("turns a plain-text refusal into an error, not a parse failure", async () => {
    await expect(answer(reply(false, "Forbidden\n"))).rejects.toThrow(/^Forbidden$/);
    await expect(answer(reply(false, ""))).rejects.toThrow("the Site manager failed");
    await expect(answer(reply(true, "<html>"))).rejects.toThrow("answered something unreadable");
  });
});

describe("rereads and the dev switch", { tags: ["sanity"] }, () => {
  afterEach(tidyPage);

  test("a write to files rereads its faces and history; a settings change only the albums", () => {
    const queries = client();
    const files = renderHook(() => useReread("files"), { wrapper: wrap(queries) });
    files.result.current();
    expect(stale(queries)).toEqual(["albums", "faces", "history"]);
    const other = client();
    const local = renderHook(() => useReread("local"), { wrapper: wrap(other) });
    local.result.current();
    expect(stale(other)).toEqual(["albums"]);
    const cloud = client();
    renderHook(() => useReread("cloud"), { wrapper: wrap(cloud) }).result.current();
    expect(stale(cloud)).toEqual(["albums", "history", "links", "local"]);
  });

  test("a job list that can't be read leaves the list empty, with nothing thrown", async () => {
    const calls = fakeBrowser({ "GET /jobs": () => [500, { error: "busy" }] });
    const { result } = renderHook(() => useNews(), { wrapper: wrap(client()) });
    await waitFor(() => expect(calls.map((c) => c.path)).toContain("/jobs"));
    expect(result.current).toEqual([]);
  });

  test("switching Dev drops everything read from a host, and keeps the rest", async () => {
    fakeBrowser({ "PUT /dev": () => [200, { dev: true }] });
    const queries = client();
    const { result } = renderHook(() => useSetDev(), { wrapper: wrap(queries) });
    result.current.mutate(true);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(queries.getQueryData(["mode"])).toEqual({ dev: true });
    expect(queries.getQueryData(["links"])).toBeUndefined();
    expect(queries.getQueryData(["other"])).toBeUndefined();
    expect(queries.getQueryData(["local"])).toBe("local");
    expect(queries.getQueryData(["changes"])).toBe("changes");
  });
});
