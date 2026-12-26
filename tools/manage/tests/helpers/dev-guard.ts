// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An app built in a test has the whole process follow its Dev switch. After each test the
// process follows none again, so a switch one test left on never refuses the next test's writes.
import { afterEach } from "vitest";
import { followDev } from "../../src/shared/dev.ts";

afterEach(() => {
  followDev(() => false);
});
