// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Every page, rendered with Astro's container API: one h1, a full head, relative links and no raw
// held marks; then the head's parts (CSP, canonical, previews, art scripts) on chosen pages.
// @vitest-environment node
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, test } from "vitest";
import { THEME_SCRIPT, csp, ogImageKey } from "../../src/lib/layout";

type MaybePromise<T> = T | Promise<T>;

/** A page module: its component and, for a dynamic route, its paths. */
interface PageModule {
  default: Parameters<AstroContainer["renderToString"]>[0];
  getStaticPaths?: () => MaybePromise<
    { params: Record<string, string | undefined>; props?: object }[]
  >;
}

const MODULES = import.meta.glob<PageModule>("../../src/pages/**/*.astro", { eager: true });

/** Every page: where its file is, its params and props. */
const PAGES = (
  await Promise.all(
    Object.entries(MODULES).map(async ([file, mod]) => ({
      file,
      mod,
      paths: (await mod.getStaticPaths?.()) ?? [{ params: {} }],
    })),
  )
).flatMap(({ file, mod, paths }) =>
  paths.map(({ params, props = {} }) => ({
    name: `${file.replace(/^.*src\/pages\//, "")} ${Object.values(params).join("/")}`.trim(),
    file,
    mod,
    params,
    props,
  })),
);

const rendered = new Map<string, string>();
let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
  const html = await Promise.all(
    PAGES.map((p) =>
      container.renderToString(p.mod.default, {
        params: p.params as Record<string, string>,
        props: p.props as Record<string, unknown>,
      }),
    ),
  );
  PAGES.forEach((p, i) => rendered.set(p.name, html[i] ?? ""));
}, 120_000);

/** A rendered page's head and body. */
const parts = (name: string): { head: string; body: string } => {
  const html = rendered.get(name) ?? "";
  const head = /<head>([\s\S]*)<\/head>/.exec(html)?.[1] ?? "";
  return { head, body: html.slice(html.indexOf("<body")) };
};

/** An address Astro gave a bundled file. */
const BUNDLED = /^\/(?:_astro\/|_image\/|@fs\/)|\?astro&type=script/;

const SITE = PAGES.filter((p) => !p.file.includes("/embed/")).map((p) => p.name);
const ALL = PAGES.map((p) => p.name);

describe("pages @smoke", () => {
  test("there is a page for every kind of route", () => {
    expect(PAGES.length).toBeGreaterThan(60);
  });

  test.each(SITE)("%s has one h1, a title and a description", (name) => {
    const { head, body } = parts(name);
    expect(body.match(/<h1\b/g)?.length).toBe(1);
    expect(head).toMatch(/<title>[^<]+<\/title>/);
    expect(head).toMatch(/<meta name="description" content="[^"]+"/);
  });

  test.each(ALL)("%s links its pages and fixed-address files relatively", (name) => {
    const absolute = [...parts(name).body.matchAll(/\s(?:href|src|srcset)="([^"]*)"/g)]
      .map((m) => m[1] ?? "")
      // Files Astro bundles (scripts, src/assets images) get its own addresses: /_astro/ in a
      // build, the source file in the container.
      .filter((u) => u.startsWith("/") && !BUNDLED.test(u));
    expect(absolute).toEqual([]);
  });

  test.each(ALL)("%s shows no raw held mark", (name) => {
    const { head, body } = parts(name);
    expect(head).not.toMatch(/⟦|\[confirm/);
    const text = body
      .replace(/<span class="tbd tbd--ask">\[confirm[^<]*<\/span>/g, "")
      .replace(/<script[\s\S]*?<\/script>/g, "");
    expect(text).not.toMatch(/⟦/);
    expect(text.replace(/>[^<]*</g, "><")).not.toMatch(/\[confirm/);
  });
});

describe("head @smoke", () => {
  test("the CSP allows the inline theme script by its hash and nothing else inline", () => {
    const hash = createHash("sha256").update(THEME_SCRIPT).digest("base64");
    const policy = csp();
    expect(policy).toContain(`script-src 'self' 'sha256-${hash}'`);
    expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("frame-src https://www.youtube-nocookie.com");
  });

  test("a page's head carries the CSP, its canonical and its previews", () => {
    const { head } = parts("studio/index.astro");
    expect(head).toContain('<meta http-equiv="Content-Security-Policy"');
    expect(head).toMatch(/<link rel="canonical" href="https?:\/\/[^"]+\/studio\/">/);
    expect(head).toContain('<meta property="og:title" content="Studio">');
    expect(head).toMatch(/og:image" content="[^"]+\/og\/studio\.png"/);
    expect(head).toContain(THEME_SCRIPT);
  });

  test("a noindex page has no canonical", () => {
    const { head } = parts("link-expired.astro");
    expect(head).toContain('<meta name="robots" content="noindex">');
    expect(head).not.toContain('rel="canonical"');
  });

  test("a photo page previews its own photo, and a film page its poster", () => {
    const photo = parts("studio/[slug]/[which].astro antarctica/1").head;
    expect(photo).toMatch(/og:image" content="[^"]+\/media\/og\/[a-z0-9-]+\.jpg"/);
    // No film is uploaded yet, so no film page exists: its preview is its poster.
    expect(ogImageKey({ film: { key: "antarctica-film" } })).toBe("antarctica-film-poster");
    // A placeholder film has no film page, so nothing points og:video at a missing MP4.
    expect(rendered.has("studio/[slug]/[which].astro antarctica/film")).toBe(false);
  });

  test("pages with art name its subjects for the art runtime, and load no art scripts themselves", () => {
    const missing = parts("404.astro");
    expect(missing.body).toContain('data-page-art="404"');
    expect(missing.head).not.toMatch(/art-(field2|page|motion)/);
  });

  test("the 404 page gets a base element", () => {
    expect(parts("404.astro").head).toMatch(/<base href="[^"]+">/);
  });

  test("a talk card shows its kind and month, and names its link by what it is", () => {
    const { body } = parts("professional/speaking.astro");
    expect(body).toMatch(/Webinar · Aug 2026/);
    expect(body).toMatch(/Talk · Mar 2024/);
    expect(body).toMatch(/Webinar · 2023/);
    expect(body).not.toMatch(/Keynote ·/);
    expect(body).toMatch(/practicalai\/221" rel="noopener">Episode page/);
    expect(body).toMatch(/1744402216627001ABKC" rel="noopener">Session page/);
  });

  test("a talk with no recording links its event page; one with both links it under the venue", () => {
    const { body } = parts("professional/speaking.astro");
    expect(body).toMatch(
      /<a class="video video--event"[^>]*href="https:\/\/changelog\.com\/practicalai\/221"/,
    );
    expect(body).toMatch(
      /<p class="talk-event"><a href="https:\/\/www\.redhat\.com\/en\/events\/webinar\/redhat-ai-day-of-learning/,
    );
  });

  test("a closed-source project links its own page, says Not public, and shows no GitHub mark", () => {
    const { body } = parts("professional/software.astro");
    const card =
      /<article class="card repo repo--closed" id="shops-by-aisle411"[\s\S]*?<\/article>/.exec(
        body,
      )?.[0] ?? "";
    expect(card).toContain(
      'href="https://www.appbrain.com/app/shops-by-aisle411/com.aisle411.shops"',
    );
    expect(card).toContain("Not public");
    expect(card).not.toContain("repo-gh");
  });

  test("an archived post is listed with no link and an Archived label", () => {
    const { body } = parts("blog/index.astro");
    const card =
      /<article class="card rc bc"><div class="bc-main">(?:(?!<\/article>)[\s\S])*Removing Billions of Parameters[\s\S]*?<\/article>/.exec(
        body,
      )?.[0] ?? "";
    expect(card).not.toContain("<a ");
    expect(card).toContain(">Archived<");
  });

  test("post cards name where the link goes, mark archived copies and date month-only posts", () => {
    const { body } = parts("blog/index.astro");
    const card = (title: string): string =>
      new RegExp(
        `<article class="card rc bc">(?:(?!</article>)[\\s\\S])*${title}[\\s\\S]*?</article>`,
      ).exec(body)?.[0] ?? "";
    const archived = card("Part 1: What is Pruning");
    expect(archived).toContain(">Archived<");
    expect(archived).toContain("Read the archived copy");
    expect(archived).toContain(">Neural Magic<");
    expect(card("Sparsifying for Better ResNet-50")).toContain("Read on Medium");
    expect(card("Sparsifying for Better ResNet-50")).toContain(">Mar 2021<");
    expect(card("Landlord wouldn&#39;t let me hang")).toContain("Read on Reddit");
    expect(
      body.match(/<section class="pin-band"[\s\S]*?<\/section>/)?.[0].match(/<article/g),
    ).toHaveLength(3);
  });

  test("a hosted paper links to its file on the site, relatively", () => {
    const { body } = parts("professional/research.astro");
    expect(body).toMatch(/<a href="(?:\.\.\/)+papers\/bluetooth-occupancy-dynamics-2016\.pdf">/);
  });

  test("an album shows its moment, story, dates and gear, and its many-trips description", () => {
    const album = parts("studio/[slug]/index.astro antarctica");
    expect(album.body).toContain("Canon EOS R8");
    expect(album.body).not.toContain("[confirm");
    expect(album.head).toMatch(/content="[^"]*: moments from my trip to /);
    const many = parts("studio/[slug]/index.astro jetblue-25-for-25").head;
    expect(many).toContain("25 for 25: moments from North America, across four countries.");
  });

  test("a coming-soon placeholder has no link, and missing project facts are hidden", () => {
    const { body } = parts("workshop/index.astro");
    expect(body).toContain("MAV Grid");
    expect(body).not.toMatch(/<a[^>]*>\s*MAV Grid/);
    const project = parts("workshop/[sub]/[slug].astro builds/couches").body;
    expect(project).not.toContain(">Materials<");
    expect(project).not.toContain(">Cost<");
  });

  test("a project with a build and a design has a page in each, and they link to each other", () => {
    const build = parts("workshop/[sub]/[slug].astro builds/kitchen-table").body;
    const design = parts("workshop/[sub]/[slug].astro designs/kitchen-table").body;
    expect(build).toContain('workshop/designs/kitchen-table/">See the design');
    expect(build).toContain("How I built it");
    expect(design).toContain('workshop/builds/kitchen-table/">See the build');
    expect(design).toContain("Free download, coming soon");
    expect(rendered.has("workshop/[sub]/[slug].astro designs/pet-shelf")).toBe(false);
  });

  test("card counts follow their number, and the research count is computed", () => {
    const { body } = parts("professional/index.astro");
    expect(body).toMatch(/\d+ papers · \d+ patents/);
    expect(body).not.toMatch(/\b1 projects\b|\b1 talks\b/);
  });

  test("the page counts beacon stays out of every non-production build", () => {
    for (const name of SITE) expect(rendered.get(name)).not.toContain("cloudflareinsights");
  });

  test("the Colophon asks for permission through the one site report form", () => {
    expect(parts("colophon.astro").body).toContain("template=bug_report.yml");
  });

  test("every embed page links back to its item's page", () => {
    for (const p of PAGES.filter((q) => q.file.includes("/embed/"))) {
      const { body } = parts(p.name);
      expect(body).toMatch(/<(img|video)\b/);
      expect(body).toContain(`/studio/${p.params["slug"]}/${p.params["which"]}/"`);
    }
  });
});
