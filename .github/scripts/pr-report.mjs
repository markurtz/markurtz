// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The PR report pr-report.yml keeps on each PR through actions/github-script: one comment, found by
 * its marker, that it rewrites after every pr.yml run, and the PR's `block:*` labels, from the
 * paths it changes and .github/filters.yml, the one list of each block's paths.
 *
 * @module
 */

/** The first line of the report comment, which finds it again. */
export const MARKER = "<!-- pr-report -->";

/** pr.yml's job that builds a change to content with the newest release's code. */
export const RELEASED_JOB = "Released code";

/**
 * Whether the run's content goes live on merge, from which of the Released code job's last two
 * steps ran, or "" when the change has no content (or the job didn't get that far).
 *
 * @param {{ name: string, steps?: { name: string, conclusion: string | null }[] }[]} jobs The
 *   run's jobs, as the API lists them.
 */
export const contentLine = (jobs) => {
  const steps = jobs.find((job) => job.name === RELEASED_JOB)?.steps ?? [];
  const ran = (/** @type {string} */ name) =>
    steps.some((step) => step.name === name && step.conclusion === "success");
  if (ran("Content goes live on merge")) return "goes live on markurtz.com when this merges";
  if (ran("Content waits for a release"))
    return "waits: it doesn't go live on merge (the Released code job says why)";
  return "";
};

/**
 * The report's text.
 *
 * @param {{ conclusion: string, runUrl: string, content?: string }} run The finished pr.yml run,
 *   and what its content does on merge.
 */
export const reportBody = ({ conclusion, runUrl, content = "" }) =>
  [
    MARKER,
    "### PR report",
    "",
    `- **CI:** [${conclusion}](${runUrl})`,
    ...(content ? [`- **Content:** ${content}`] : []),
  ].join("\n");

/**
 * Updates the PR's report comment, or adds it.
 *
 * @param {{ github: any, context: any }} api What actions/github-script passes in.
 * @param {{ number: number, conclusion: string, runUrl: string, runId?: number }} run The PR
 *   and its finished run, whose jobs say what its content does on merge.
 * @returns {Promise<"updated" | "created">} What it did.
 */
export const upsertReport = async ({ github, context }, { number, conclusion, runUrl, runId }) => {
  const { owner, repo } = context.repo;
  const jobs = runId
    ? await github.paginate(github.rest.actions.listJobsForWorkflowRun, {
        owner,
        repo,
        run_id: runId,
        per_page: 100,
      })
    : [];
  const body = reportBody({ conclusion, runUrl, content: contentLine(jobs) });
  /** @type {{ id: number, body?: string, user?: { type?: string } | null }[]} */
  const comments = await github.paginate(github.rest.issues.listComments, {
    owner,
    repo,
    issue_number: number,
    per_page: 100,
  });
  const mine = comments.find((c) => c.user?.type === "Bot" && c.body?.startsWith(MARKER));
  if (mine) {
    await github.rest.issues.updateComment({ owner, repo, comment_id: mine.id, body });
    return "updated";
  }
  await github.rest.issues.createComment({ owner, repo, issue_number: number, body });
  return "created";
};

/** The blocks of .github/filters.yml that get no label: every change matches them. */
const UNLABELED = new Set(["all", "repo"]);

/** The start of a label that names a block. */
export const BLOCK_LABEL = "block:";

/**
 * Reads .github/filters.yml: each block's path patterns. The file is a map of lists of quoted
 * strings, which this reads without a YAML library; any other line throws, naming it.
 *
 * @param {string} text The file's text.
 * @returns {Map<string, string[]>}
 */
export const readFilters = (text) => {
  /** @type {Map<string, string[]>} */
  const filters = new Map();
  let block = "";
  text.split("\n").forEach((raw, i) => {
    const line = raw.trimEnd();
    if (!line.trim() || line.trimStart().startsWith("#")) return;
    const name = /^([A-Za-z0-9_-]+):$/.exec(line)?.[1];
    const pattern = /^\s+-\s+(["'])(.+)\1$/.exec(line)?.[2];
    if (name) filters.set((block = name), []);
    else if (pattern && block) filters.get(block)?.push(pattern);
    else throw new Error(`filters.yml:${i + 1}: neither a block nor a quoted path: ${line}`);
  });
  return filters;
};

/**
 * Whether a path matches a filter's pattern, as dorny/paths-filter matches it for CI: `**` is any
 * run of folders, `*` anything inside one name, and a name that starts with a dot matches like
 * any other. A pattern that starts with `!` matches every path its rest doesn't.
 *
 * @param {string} path A changed file.
 * @param {string} pattern One of a block's patterns.
 * @returns {boolean}
 */
export const matchesFilter = (path, pattern) => {
  if (pattern.startsWith("!")) return !matchesFilter(path, pattern.slice(1));
  const source = pattern
    .split(/(\*\*\/|\*\*|\*|\?)/)
    .map((part) =>
      part === "**/"
        ? "(?:.*/)?"
        : part === "**"
          ? ".*"
          : part === "*"
            ? "[^/]*"
            : part === "?"
              ? "[^/]"
              : part.replace(/[.+^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");
  return new RegExp(`^${source}$`).test(path);
};

/**
 * The block labels a change gets: one for each block a changed file is in.
 *
 * @param {Map<string, string[]>} filters Each block's patterns.
 * @param {string[]} files The paths the PR changes.
 * @returns {string[]}
 */
export const blockLabels = (filters, files) =>
  [...filters]
    .filter(
      ([block, patterns]) =>
        !UNLABELED.has(block) &&
        patterns.some((pattern) => files.some((file) => matchesFilter(file, pattern))),
    )
    .map(([block]) => `${BLOCK_LABEL}${block}`);

/**
 * Puts the PR's block labels in step with the paths it changes now: adds the ones it lacks and
 * takes off the ones that no longer apply. Other labels are left alone.
 *
 * @param {{ github: any, context: any }} api What actions/github-script passes in.
 * @param {{ number: number, filters: string }} pr The PR, and the text of .github/filters.yml.
 * @returns {Promise<{ added: string[], removed: string[] }>} What it changed.
 */
export const syncLabels = async ({ github, context }, { number, filters }) => {
  const { owner, repo } = context.repo;
  /** @type {{ filename: string, previous_filename?: string }[]} */
  const files = await github.paginate(github.rest.pulls.listFiles, {
    owner,
    repo,
    pull_number: number,
    per_page: 100,
  });
  // A rename changes the folder it left as well as the one it went to.
  const paths = files.flatMap((file) =>
    file.previous_filename ? [file.filename, file.previous_filename] : [file.filename],
  );
  const wanted = blockLabels(readFilters(filters), paths);
  /** @type {{ name: string }[]} */
  const labels = await github.paginate(github.rest.issues.listLabelsOnIssue, {
    owner,
    repo,
    issue_number: number,
    per_page: 100,
  });
  const current = labels.map((label) => label.name);
  const added = wanted.filter((label) => !current.includes(label));
  const removed = current.filter(
    (label) => label.startsWith(BLOCK_LABEL) && !wanted.includes(label),
  );
  if (added.length)
    await github.rest.issues.addLabels({ owner, repo, issue_number: number, labels: added });
  for (const name of removed)
    // oxlint-disable-next-line no-await-in-loop -- a handful at most, one call each
    await github.rest.issues.removeLabel({ owner, repo, issue_number: number, name });
  return { added, removed };
};
