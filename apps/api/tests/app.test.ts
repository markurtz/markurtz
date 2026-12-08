// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { createApp } from "../src/app.ts";
import { readConfig } from "../src/config.ts";
import { readContent } from "../src/content.ts";
import { memoryMailer, resendMailer } from "../src/email.ts";
import { rateLimiter, safeReturn } from "../src/routes/contact.ts";
import { testSpam, turnstileSpam } from "../src/spam.ts";

const SITE = "https://markurtz.github.io/markurtz/";
const content = readContent(fileURLToPath(new URL("../../../content", import.meta.url)));
const config = readConfig({
  SITE_URL: SITE,
  CONTACT_TO: "mark@example.test",
  CONTACT_FROM: "site@example.test",
});

const setup = (limit?: (key: string) => boolean) => {
  const mailer = memoryMailer();
  const app = createApp({ config, content, mailer, spam: testSpam(), ...(limit ? { limit } : {}) });
  return { app, mailer };
};

const good = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  message: "I'd like to talk about a build.",
  token: "pass",
};

const postJson = (app: ReturnType<typeof setup>["app"], body: Record<string, string>) =>
  app.request("/contact", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://markurtz.github.io" },
    body: JSON.stringify(body),
  });

const postForm = (app: ReturnType<typeof setup>["app"], body: Record<string, string>) =>
  app.request("/contact", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });

describe("POST /contact (N-148, N-156)", () => {
  test("a good message is mailed to Mark with the sender as reply-to", async () => {
    const { app, mailer } = setup();
    const res = await postJson(app, good);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({
      to: "mark@example.test",
      replyTo: "ada@example.com",
      subject: "Site message from Ada Lovelace",
    });
  });

  test("a bad email answers 400 in words and sends nothing", async () => {
    const { app, mailer } = setup();
    const res = await postJson(app, { ...good, email: "not-an-email" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      ok: false,
      error: "Enter a full email address, like name@example.com.",
    });
    expect(mailer.sent).toHaveLength(0);
  });

  test("a filled trap field answers success and sends nothing", async () => {
    const { app, mailer } = setup();
    const res = await postJson(app, { ...good, website: "https://spam.example" });
    expect(res.status).toBe(200);
    expect(mailer.sent).toHaveLength(0);
  });

  test("a failed spam check answers 403 and sends nothing", async () => {
    const { app, mailer } = setup();
    const res = await postJson(app, { ...good, token: "bot" });
    expect(res.status).toBe(403);
    expect(mailer.sent).toHaveLength(0);
  });

  test("too many messages from one address answer 429", async () => {
    const { app } = setup(() => false);
    expect((await postJson(app, good)).status).toBe(429);
  });

  test("a plain form post is redirected back to its page on the site", async () => {
    const { app, mailer } = setup();
    const res = await postForm(app, {
      ...good,
      "cf-turnstile-response": "pass",
      return: `${SITE}about/`,
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${SITE}about/#contact-sent`);
    expect(mailer.sent).toHaveLength(1);
    const bad = await postForm(app, { ...good, email: "x", return: `${SITE}about/` });
    expect(bad.headers.get("location")).toBe(`${SITE}about/#contact-error`);
  });

  test("a form post never redirects off the site", async () => {
    const { app } = setup();
    const res = await postForm(app, {
      ...good,
      token: "pass",
      return: "https://evil.example/phish",
    });
    expect(res.headers.get("location")).toBe(`${SITE}#contact-sent`);
    expect(safeReturn("https://markurtz.github.io/other-repo/", SITE)).toBe(SITE);
    expect(safeReturn("javascript:alert(1)", SITE)).toBe(SITE);
  });

  test("the site's script gets JSON back for a FormData post", async () => {
    const { app } = setup();
    const body = new FormData();
    for (const [k, v] of Object.entries(good)) body.set(k, v);
    const res = await app.request("/contact", {
      method: "POST",
      headers: { accept: "application/json" },
      body,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  test("a mail failure answers 502", async () => {
    const app = createApp({
      config,
      content,
      spam: testSpam(),
      mailer: { send: async () => Promise.reject(new Error("down")) },
    });
    expect((await postJson(app, good)).status).toBe(502);
  });

  test("CORS admits only the site's origin", async () => {
    const { app } = setup();
    const ok = await app.request("/contact", {
      method: "OPTIONS",
      headers: { origin: "https://markurtz.github.io", "access-control-request-method": "POST" },
    });
    expect(ok.headers.get("access-control-allow-origin")).toBe("https://markurtz.github.io");
    const no = await app.request("/contact", {
      method: "OPTIONS",
      headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
    });
    expect(no.headers.get("access-control-allow-origin")).not.toBe("https://evil.example");
  });
});

describe("GET /oembed (N-149, N-156)", () => {
  const work = content.studio.find((s) => !s.yt && s.film);
  if (!work) throw new Error("no work with a film in content");

  test("answers a photo address with an iframe of its embed page", async () => {
    const { app } = setup();
    const res = await app.request(
      `/oembed?url=${encodeURIComponent(`${SITE}studio/${work.slug}/1/`)}`,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      type: string;
      html: string;
      width: number;
      height: number;
      provider_url: string;
    };
    expect(body.type).toBe("rich");
    expect(body.html).toContain(`src="${SITE}embed/studio/${work.slug}/1/"`);
    expect(body.width).toBe(960);
    expect(body.height).toBeGreaterThan(0);
    expect(body.provider_url).toBe(SITE);
  });

  test("answers a film address and honours maxwidth", async () => {
    const { app } = setup();
    const res = await app.request(
      `/oembed?maxwidth=480&url=${encodeURIComponent(`${SITE}studio/${work.slug}/film/`)}`,
    );
    const body = (await res.json()) as { width: number; height: number; html: string };
    expect(body.width).toBe(480);
    expect(body.height).toBe(270);
    expect(body.html).toContain("/film/");
  });

  test.each([
    ["an unknown work", `${SITE}studio/no-such-trip/1/`],
    ["a photo past the end", `${SITE}studio/${work.slug}/999/`],
    ["a list page", `${SITE}studio/`],
    ["another site", "https://example.com/studio/x/1/"],
    ["not an address", "nope"],
  ])("answers 404 for %s", async (_what, url) => {
    const { app } = setup();
    expect((await app.request(`/oembed?url=${encodeURIComponent(url)}`)).status).toBe(404);
  });

  test("offers JSON only", async () => {
    const { app } = setup();
    expect(
      (
        await app.request(
          `/oembed?format=xml&url=${encodeURIComponent(`${SITE}studio/${work.slug}/1/`)}`,
        )
      ).status,
    ).toBe(501);
  });
});

describe("headers and health (N-100, N-150)", () => {
  test.each(["/health", "/oembed?url=x", "/contact", "/nowhere"])(
    "%s carries the security headers",
    async (path) => {
      const { app } = setup();
      const res = await app.request(
        path,
        path === "/contact"
          ? { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }
          : {},
      );
      expect(res.headers.get("strict-transport-security")).toMatch(/max-age=\d+/);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
      expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    },
  );

  test("health answers 200", async () => {
    const { app } = setup();
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("drivers and settings", () => {
  test("settings name each missing value", () => {
    expect(() => readConfig({ EMAIL_DRIVER: "resend" })).toThrow(
      /RESEND_API_KEY[\s\S]*CONTACT_TO[\s\S]*CONTACT_FROM/,
    );
    expect(() => readConfig({ SPAM_DRIVER: "turnstile" })).toThrow(/TURNSTILE_SECRET/);
    expect(readConfig({}).SITE_ORIGIN).toBe("https://markurtz.github.io");
  });

  test("Turnstile is asked with the secret and the token", async () => {
    let sent = "";
    const fake = (async (_url: string | URL | Request, init?: RequestInit) => {
      sent = String(init?.body);
      return Response.json({ success: sent.includes("response=good") });
    }) as typeof fetch;
    expect(await turnstileSpam("s3cret", fake).verify("good", "1.2.3.4")).toBe(true);
    expect(sent).toContain("secret=s3cret");
    expect(await turnstileSpam("s3cret", fake).verify("bad")).toBe(false);
    expect(await turnstileSpam("s3cret", fake).verify("")).toBe(false);
  });

  test("Resend is called with the key and the reply-to", async () => {
    let auth = "";
    let body = "";
    const fake = (async (_url: string | URL | Request, init?: RequestInit) => {
      auth = new Headers(init?.headers).get("authorization") ?? "";
      body = String(init?.body);
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    await resendMailer("re_test", fake).send({
      to: "m@example.test",
      from: "s@example.test",
      replyTo: "a@example.com",
      subject: "Hi",
      text: "Hello",
    });
    expect(auth).toBe("Bearer re_test");
    expect(JSON.parse(body)).toMatchObject({ reply_to: "a@example.com", to: ["m@example.test"] });
  });

  test("the rate limit allows five messages per address in ten minutes", () => {
    let now = 0;
    const limit = rateLimiter(() => now);
    for (let i = 0; i < 5; i++) expect(limit("a")).toBe(true);
    expect(limit("a")).toBe(false);
    expect(limit("b")).toBe(true);
    now = 10 * 60 * 1000 + 1;
    expect(limit("a")).toBe(true);
  });
});
