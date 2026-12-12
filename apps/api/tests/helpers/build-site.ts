// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The integration project's global setup: the built site whose share page the Worker rewrites.
// INT_REUSE=1 reads the build already in place, for a quicker rerun.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildTarget } from "../../../../tests/helpers/build-site";
import { BUILD_ROOT } from "../../../../tests/helpers/site";

export default function setup(): void {
  if (process.env["INT_REUSE"] === "1" && existsSync(join(BUILD_ROOT, "launch/index.html"))) return;
  buildTarget("launch");
}
