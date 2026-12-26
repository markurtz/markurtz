// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The dev server's content problem page: the problem, naming its file, in the page's first <pre>.
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, test } from "vitest";
import ContentProblem from "../../../src/integrations/content-problem.astro";
import { ContentError } from "../../../src/lib/content/problems";
import { pageContext } from "../../../src/lib/html";

describe("the content problem page", { tags: ["sanity"] }, () => {
  test("shows the problem it is handed in its first pre, escaped, and answers 500", async () => {
    const container = await AstroContainer.create();
    const res = await container.renderToResponse(ContentProblem, {
      locals: {
        ctx: pageContext(""),
        contentProblem: new ContentError("src/content/x/page.yaml", ["gear: <saw>"]),
      },
    });
    expect(res.status).toBe(500);
    const html = await res.text();
    expect(html).toContain("<title>Content problem</title>");
    expect(html).toMatch(/<meta name="content-problem"/);
    expect(html).toMatch(
      /<pre>src\/content\/x\/page\.yaml is not valid:\n {2}- gear: &lt;saw&gt;<\/pre>/,
    );
  });

  test("says so when no problem was handed to it", async () => {
    const container = await AstroContainer.create();
    expect(await container.renderToString(ContentProblem)).toContain(
      "No content problem was handed to this page.",
    );
  });
});
