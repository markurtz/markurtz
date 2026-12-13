// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The joined tests' integration project: the client Worker in the Workers runtime, with the
// site's launch build made once per run. Their browser tests run in Playwright
// (playwright.config.ts).
import { packageConfig } from "@markurtz/testing/package-config";

export default packageConfig(["./helpers/build-site.ts"], { tests: "." });
