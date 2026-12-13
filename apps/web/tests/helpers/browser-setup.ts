// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Setup for the browser project (tests/unit/**/*.browser.test.ts): each test checks its tags and
// starts from an empty page. No network: these tests load only files from the repo.
import { afterEach, beforeEach } from "vitest";
import { checkTags } from "../../../../tests/helpers/tags";

beforeEach((ctx) => checkTags(ctx.task));
afterEach(() => {
  document.body.replaceChildren();
});
