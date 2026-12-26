// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The search index's build step, over a stand-in for Pagefind and a built site in a scratch folder:
// it indexes the folder, adds a result for each tag Studio offers, writes the index and ships none
// of Pagefind's own pop-ups.
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { withTaggedPhotos } from "../../helpers/tags";

const pf = vi.hoisted(() => ({
  createIndex: vi.fn<(o: unknown) => Promise<{ index: unknown }>>(),
  close: vi.fn<() => Promise<void>>(async () => undefined),
}));
vi.mock("pagefind", () => pf);

const { searchIndex } = await import("../../../src/integrations/search");

/** What the stand-in index was asked to do. */
const fakeIndex = (errors: string[] = []) => {
  const index = {
    addDirectory: vi.fn<(o: unknown) => Promise<{ page_count: number; errors: string[] }>>(
      async () => ({ page_count: 42, errors }),
    ),
    addCustomRecord: vi.fn<(r: unknown) => Promise<{ errors: string[] }>>(async () => ({
      errors: [],
    })),
    writeFiles: vi.fn<(o: { outputPath: string }) => Promise<{ errors: string[] }>>(
      async ({ outputPath }) => {
        await mkdir(outputPath, { recursive: true });
        await Promise.all(
          ["pagefind.js", "pagefind-ui.js", "pagefind-ui.css", "pagefind-highlight.js"].map((f) =>
            writeFile(join(outputPath, f), ""),
          ),
        );
        return { errors: [] };
      },
    ),
  };
  pf.createIndex.mockResolvedValue({ index });
  return index;
};

let out = "";
const logger = { info: vi.fn<(m: string) => void>() };
/** Runs the build step on the scratch site. */
const build = async (): Promise<void> => {
  const hook = searchIndex().hooks["astro:build:done"] as unknown as (o: {
    dir: URL;
    logger: typeof logger;
  }) => Promise<void>;
  await hook({ dir: pathToFileURL(`${out}/`), logger });
};
const studio = (html: string): Promise<void> =>
  mkdir(join(out, "studio"), { recursive: true }).then(() =>
    writeFile(join(out, "studio", "index.html"), html),
  );

beforeEach(async () => {
  out = await mkdtemp(join(tmpdir(), "search-"));
});
afterEach(async () => {
  await rm(out, { recursive: true, force: true });
  vi.clearAllMocks();
});

describe("searchIndex", { tags: ["sanity"] }, () => {
  test("indexes the built site, adds each tag Studio offers, and ships only its own pop-up", async () => {
    const index = fakeIndex();
    await studio(
      `<section data-tag-heading="Photos tagged {tag}"><option data-tag="penguin" data-name="penguin">`,
    );
    await build();
    expect(pf.createIndex).toHaveBeenCalledWith({ forceLanguage: "en" });
    expect(index.addDirectory).toHaveBeenCalledWith({ path: `${out}/` });
    expect(index.addCustomRecord).toHaveBeenCalledWith({
      url: "/studio/?tag=penguin",
      content: "Photos tagged penguin. penguin",
      language: "en",
      meta: { title: "Photos tagged penguin", section: "studio" },
    });
    expect(pf.close).toHaveBeenCalledOnce();
    expect(await readdir(join(out, "pagefind"))).toEqual(["pagefind.js"]);
    expect(logger.info).toHaveBeenCalledWith("search index: 42 pages");
  });

  test("a tag's name reads as written, not as Studio's escaped HTML", async () => {
    const index = fakeIndex();
    // As Studio's page writes them: a section per tag, its attributes escaped.
    await studio(
      `<div data-tag-heading="Photos tagged {tag}"><section class="tag-set" id="tag-alexs-parents" data-tag="alexs-parents" data-name="Alex&#39;s parents &amp; Rock &quot;n&quot; R&#x6f;ll"></section>`,
    );
    await build();
    expect(index.addCustomRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/studio/?tag=alexs-parents",
        meta: { title: `Photos tagged Alex's parents & Rock "n" Roll`, section: "studio" },
      }),
    );
  });

  test.each([
    ["&lt;b&gt; &apos;", "<b> '"],
    ["&#65;&#x42;", "AB"],
    ["&nbsp; &#0; &#x110000;", "&nbsp; &#0; &#x110000;"],
    // Half of a surrogate pair is no character on its own.
    ["&#xD800; &#57343;", "&#xD800; &#57343;"],
    ["plain", "plain"],
  ])("a tag named %j in the page's HTML is found as %j", async (text, want) => {
    const index = fakeIndex();
    await studio(
      `<div data-tag-heading="{tag}"><section data-tag="x" data-name="${text}"></section>`,
    );
    await build();
    expect(index.addCustomRecord.mock.calls.map(([r]) => r)).toMatchObject([
      { meta: { title: want } },
    ]);
  });

  test("reads the tags from the page Studio really writes, whatever sits between its attributes", async () => {
    const index = fakeIndex();
    const pages = await withTaggedPhotos(3, () => import("../../helpers/pages"));
    const { doc } = await pages.renderRoute("studio/index.astro");
    const html = doc.documentElement.outerHTML;
    expect(html).toContain("data-tag-results");
    await studio(html);
    await build();
    expect(index.addCustomRecord.mock.calls.map(([r]) => r)).toEqual([
      {
        url: "/studio/?tag=penguin",
        content: "Photos tagged penguin. penguin",
        language: "en",
        meta: { title: "Photos tagged penguin", section: "studio" },
      },
    ]);
  });

  test("a tag's attributes are read in any order, with others between them", async () => {
    const index = fakeIndex();
    await studio(
      `<div data-tag-results data-tag-heading="{tag}"><section data-name="Ice &amp; snow" class="tag-set" id="tag-ice" data-tag="ice"></section><section data-tag="sea" hidden data-name="Sea"></section></div>`,
    );
    await build();
    expect(index.addCustomRecord.mock.calls.map(([r]) => r)).toMatchObject([
      { url: "/studio/?tag=ice", meta: { title: "Ice & snow" } },
      { url: "/studio/?tag=sea", meta: { title: "Sea" } },
    ]);
  });

  test("a page with tag results none of which can be read stops the build", async () => {
    fakeIndex();
    await studio(
      `<div data-tag-results data-tag-heading="Photos tagged {tag}"><section data-photo-tag="ice"></section></div>`,
    );
    await expect(build()).rejects.toThrow("none could be read");
  });

  test("a tag's value is escaped for its address, and a dollar sign in its name is kept as written", async () => {
    const index = fakeIndex();
    await studio(
      `<div data-tag-heading="Photos tagged {tag}"><section data-tag="a&amp;b c" data-name="Cost $&amp; $1"></section>`,
    );
    await build();
    expect(index.addCustomRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/studio/?tag=a%26b%20c",
        meta: { title: "Photos tagged Cost $& $1", section: "studio" },
      }),
    );
  });

  test("a build with no Studio page stops, and Pagefind's process is stopped with it", async () => {
    fakeIndex();
    await expect(build()).rejects.toThrow(/ENOENT.*studio/);
    expect(pf.close).toHaveBeenCalledOnce();
  });

  test("stops the build when Pagefind can't add a tag or write the index", async () => {
    const index = fakeIndex();
    await studio(`<option data-tag="ice" data-name="ice">`);
    index.addCustomRecord.mockResolvedValueOnce({ errors: ["no room"] });
    await expect(build()).rejects.toThrow("Pagefind: no room");
    index.writeFiles.mockResolvedValueOnce({ errors: ["disk full"] });
    await expect(build()).rejects.toThrow("Pagefind: disk full");
  });

  test("with no tags on Studio, it adds no tag results", async () => {
    const index = fakeIndex();
    await studio("<main></main>");
    await build();
    expect(index.addCustomRecord).not.toHaveBeenCalled();
  });

  test("a tag without Studio's heading is titled by its name", async () => {
    const index = fakeIndex();
    await studio(`<option data-tag="ice" data-name="ice">`);
    await build();
    expect(index.addCustomRecord).toHaveBeenCalledWith(
      expect.objectContaining({ meta: { title: "ice", section: "studio" } }),
    );
  });

  test("stops the build when Pagefind can't start or can't read a page", async () => {
    pf.createIndex.mockResolvedValueOnce({ index: undefined });
    await expect(build()).rejects.toThrow("Pagefind could not start");
    fakeIndex(["bad page", "worse page"]);
    await expect(build()).rejects.toThrow("Pagefind: bad page; worse page");
    // Pagefind's own process is stopped each time even so.
    expect(pf.close).toHaveBeenCalledTimes(2);
  });
});
