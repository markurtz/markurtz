// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The integration project's global setup: the built site whose share page the Worker rewrites.
// INT_REUSE=1 reads the build already in place, for a quicker rerun.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildTarget } from "../../apps/web/tests/helpers/build-site";
import { BUILD_ROOT } from "../../apps/web/tests/helpers/site";

export default function setup(): void {
  if (process.env["INT_REUSE"] === "1" && existsSync(join(BUILD_ROOT, "launch/index.html"))) return;
  buildTarget("launch");
}
