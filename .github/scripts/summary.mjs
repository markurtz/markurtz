// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the workflow scripts hand back to their job: lines appended to $GITHUB_STEP_SUMMARY and
 * step outputs appended to $GITHUB_OUTPUT, each when the run has one (a local run or a test may
 * not).
 *
 * @module
 */

import { appendFileSync } from "node:fs";

/**
 * Adds lines to the job's summary.
 *
 * @param {string[]} lines Markdown lines, each written with a newline.
 * @param {Record<string, string | undefined>} [env] The environment that names the file.
 */
export const addSummary = (lines, env = process.env) => {
  const file = env.GITHUB_STEP_SUMMARY;
  if (file && lines.length) appendFileSync(file, lines.map((line) => `${line}\n`).join(""), "utf8");
};

/**
 * Writes step outputs, one `<name>=<value>` line each.
 *
 * @param {Record<string, string>} outputs The outputs.
 */
export const addOutput = (outputs) => {
  const file = process.env.GITHUB_OUTPUT;
  if (file)
    appendFileSync(
      file,
      Object.entries(outputs)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(""),
      "utf8",
    );
};
