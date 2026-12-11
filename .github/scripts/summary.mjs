// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The job summary the workflow scripts write to: lines appended to $GITHUB_STEP_SUMMARY, when the
 * run has one (a local run or a test may not).
 *
 * @module
 */

import { appendFileSync } from "node:fs";

/**
 * Adds lines to the job's summary.
 *
 * @param {string[]} lines Markdown lines, each written with a newline.
 */
export const addSummary = (lines) => {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file && lines.length) appendFileSync(file, lines.map((line) => `${line}\n`).join(""), "utf8");
};
