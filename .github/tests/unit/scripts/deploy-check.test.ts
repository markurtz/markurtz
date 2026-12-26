// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The check of what workers.yml deployed: the home page, the changed pages, the client page and
// the Worker's refusal of a made-up link.
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { main } from "../../../scripts/deploy.mjs";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { CLIENT_PAGE, ORIGIN, fakeFetch, type Options } from "../../helpers/deploy";

/** Runs `check`, as workers.yml does, and gives each problem it names. */
const checkLive = async (
  origin: string,
  parts: { site?: boolean; client?: boolean; pages?: { path: string; title: string }[] },
  options: Options,
): Promise<string[]> => {
  const printed = captureConsole();
  withEnv({ PAGES: parts.pages ? JSON.stringify(parts.pages) : undefined });
  const flags = [...(parts.site ? ["--site"] : []), ...(parts.client ? ["--client"] : [])];
  await main(["check", origin, ...flags], options);
  return printed.error.map((line) => line.replace(/^::error::/, ""));
};

describe("the check of what was deployed", { tags: ["sanity"] }, () => {
  test("passes when the home page, the client page and the Worker's refusal answer", async () => {
    const { get, asked } = fakeFetch({
      [`GET ${ORIGIN}/`]: [200],
      [`GET ${ORIGIN}${CLIENT_PAGE}`]: [200],
      [`POST ${ORIGIN}/clients/api/session`]: [403],
    });
    expect(await checkLive(ORIGIN, { site: true, client: true }, { get, wait: 0 })).toEqual([]);
    expect(asked).toEqual([
      `GET ${ORIGIN}/`,
      `GET ${ORIGIN}${CLIENT_PAGE}`,
      // A link no client holds, so the Worker refuses it.
      `POST ${ORIGIN}/clients/api/session as Bearer not-a-real-link`,
    ]);
  });

  test("asks for the client page under Studio, where the site has it", async () => {
    const { get, asked } = fakeFetch({
      [`GET ${ORIGIN}/studio/clients/`]: [200],
      [`POST ${ORIGIN}/clients/api/session`]: [403],
    });
    expect(await checkLive(ORIGIN, { client: true }, { get, wait: 0 })).toEqual([]);
    expect(asked[0]).toBe(`GET ${ORIGIN}/studio/clients/`);
  });

  test("tries again while a page is still on its way", async () => {
    const { get, asked } = fakeFetch({ [`GET ${ORIGIN}/`]: [503, 503, 200] });
    expect(await checkLive(ORIGIN, { site: true }, { get, wait: 0 })).toEqual([]);
    expect(asked).toHaveLength(3);
  });

  test("names each part that doesn't answer as it should, after five tries", async () => {
    const { get, asked } = fakeFetch({
      [`GET ${ORIGIN}${CLIENT_PAGE}`]: [404],
      [`POST ${ORIGIN}/clients/api/session`]: [200],
    });
    expect(await checkLive(ORIGIN, { site: true, client: true }, { get, wait: 0 })).toEqual([
      `${ORIGIN}/ answered 0, not 200`,
      `${ORIGIN}${CLIENT_PAGE} answered 404, not 200`,
      "the client Worker answered a made-up link with 200, not 403",
    ]);
    expect(asked).toHaveLength(15);
  });

  test("each changed page answers 200 and shows its title, after tries", async () => {
    const asked: string[] = [];
    const answers: Record<string, Response[]> = {
      [`${ORIGIN}/a/`]: [new Response("<title>A</title>")],
      [`${ORIGIN}/b/`]: [new Response("<title>Old</title>")],
      [`${ORIGIN}/c/`]: [new Response(null, { status: 404 })],
    };
    const get = (async (url: string) => {
      asked.push(String(url));
      if (String(url) === `${ORIGIN}/`) return new Response(null, { status: 200 });
      const answer = answers[String(url)]?.[0];
      if (!answer) throw new Error("offline");
      return answer.clone();
    }) as typeof fetch;
    const pages = [
      { path: "/a/", title: "A" },
      { path: "/b/", title: "B" },
      { path: "/c/", title: "C" },
      { path: "/d/", title: "D" },
    ];
    expect(await checkLive(ORIGIN, { site: true, pages }, { get, wait: 0 })).toEqual([
      `${ORIGIN}/b/ doesn't show its title, B`,
      `${ORIGIN}/c/ answered 404, not 200`,
      `${ORIGIN}/d/ answered 0, not 200`,
    ]);
    expect(asked.filter((u) => u.endsWith("/a/"))).toHaveLength(1);
    expect(asked.filter((u) => u.endsWith("/b/"))).toHaveLength(5);
    expect(await checkLive(ORIGIN, { pages }, { get, wait: 0 })).toEqual([]);
  });

  test("a changed page built with no title only has to answer", async () => {
    // No title element at all: a check that looked for an empty one would fail it.
    const get = (async (url: string) =>
      new Response("<html><body>A page</body></html>", {
        status: String(url).endsWith("/gone/") ? 404 : 200,
      })) as typeof fetch;
    const pages = [
      { path: "/untitled/", title: "" },
      { path: "/gone/", title: "" },
    ];
    expect(await checkLive(ORIGIN, { site: true, pages }, { get, wait: 0 })).toEqual([
      `${ORIGIN}/gone/ answered 404, not 200`,
    ]);
  });

  test("checks nothing when nothing was deployed", async () => {
    const { get, asked } = fakeFetch({});
    expect(await checkLive(ORIGIN, {}, { get, wait: 0 })).toEqual([]);
    expect(asked).toEqual([]);
  });

  test("waits between tries by default", async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { get } = fakeFetch({ [`GET ${ORIGIN}/`]: [503, 200] });
    const done = checkLive(ORIGIN, { site: true }, { get });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await done).toEqual([]);
  });
});
