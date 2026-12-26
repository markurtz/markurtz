// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// No test file leaves its scratch folders behind: every one made with `tempFolder` goes when the
// file's tests have ended.
import { afterAll } from "vitest";
import { removeTempFolders } from "./temp.ts";

afterAll(() => {
  removeTempFolders();
});
