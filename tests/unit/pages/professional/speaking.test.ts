// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Speaking (pages map row 5): talk cards show kind and month, name their links, and link the event
// page for a talk with no recording.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";

const FILE = "professional/speaking.astro";

describe("professional/speaking.astro", { tags: ["sanity"] }, () => {
  test("a talk card shows its kind and month, and names its link by what it is", async () => {
    const { body } = await renderRoute(FILE);
    expect(body).toMatch(/Webinar · Aug 2026/);
    expect(body).toMatch(/Talk · Mar 2024/);
    expect(body).toMatch(/Webinar · 2023/);
    expect(body).not.toMatch(/Keynote ·/);
    expect(body).toMatch(/practicalai\/221" rel="noopener">Episode page/);
    expect(body).toMatch(/1744402216627001ABKC" rel="noopener">Session page/);
  });

  test("a talk with no recording links its event page; one with both links it under the venue", async () => {
    const { body } = await renderRoute(FILE);
    expect(body).toMatch(
      /<a class="video video--event"[^>]*href="https:\/\/changelog\.com\/practicalai\/221"/,
    );
    expect(body).toMatch(
      /<p class="talk-event"><a href="https:\/\/www\.redhat\.com\/en\/events\/webinar\/redhat-ai-day-of-learning/,
    );
  });
});
