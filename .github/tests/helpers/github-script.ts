// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A fake of what actions/github-script hands a script: `github` with the REST methods the
// workflow scripts call, `context` and `core`. Lists come back whole from `paginate`; every write
// is recorded, and the job summary goes to a temporary file.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { withEnv } from "@markurtz/testing/env";
import { readIn, tempDir } from "@markurtz/testing/fs";

/** What a fake holds: each listing by the REST method's name, and single-call answers. */
export interface FakeData {
  lists?: Readonly<Record<string, readonly unknown[]>>;
  workflowRuns?: readonly unknown[];
  eventName?: string;
  sha?: string;
  /** The run's ref, such as refs/heads/main. */
  ref?: string;
  /** The tip of whichever branch is asked for. */
  head?: string;
  /** The pull request `pulls.get` answers with. */
  pull?: Readonly<Record<string, unknown>>;
}

/** A fake github-script API, with what it saw. */
export interface FakeScript {
  api: { github: any; context: any; core: any };
  /** Each write, as [method, its arguments]. */
  writes: [string, Record<string, unknown>][];
  /** Each listing asked for, as [method, its arguments]. */
  reads: [string, Record<string, unknown>][];
  outputs: Record<string, string>;
  notices: string[];
  /** What `core.setFailed` was told, and `core.info`. */
  failed: string[];
  info: string[];
  /** The job summary so far. */
  summary: () => string;
}

/** The REST methods the scripts list through paginate, by group. */
const LISTS = {
  issues: ["listForRepo", "listComments", "listLabelsOnIssue"],
  pulls: ["list", "listFiles"],
  actions: ["listWorkflowRunArtifacts", "listWorkflowRunsForRepo", "listJobsForWorkflowRun"],
} as const;

/** Builds the fake. */
export const fakeScript = ({
  lists = {},
  workflowRuns = [],
  eventName = "push",
  sha = "a".repeat(40),
  ref = "refs/heads/main",
  head = sha,
  pull = {},
}: FakeData = {}): FakeScript => {
  const writes: FakeScript["writes"] = [];
  const reads: FakeScript["reads"] = [];
  const outputs: Record<string, string> = {};
  const notices: string[] = [];
  const failed: string[] = [];
  const info: string[] = [];
  const read = (name: string, data: unknown) => async (args: Record<string, unknown>) => {
    reads.push([name, args]);
    return { data };
  };
  const write =
    (name: string, data: unknown = {}) =>
    async (args: Record<string, unknown>) => {
      writes.push([name, args]);
      return { data };
    };
  const rest: Record<string, Record<string, unknown>> = {
    issues: {
      create: write("issues.create", { number: 9, html_url: "https://example.test/9" }),
      createComment: write("issues.createComment"),
      updateComment: write("issues.updateComment"),
      update: write("issues.update"),
      addLabels: write("issues.addLabels"),
      removeLabel: write("issues.removeLabel"),
    },
    pulls: { get: read("pulls.get", pull) },
    repos: {
      get: read("repos.get", { default_branch: "main" }),
      getBranch: read("repos.getBranch", { commit: { sha: head } }),
    },
    actions: {
      listWorkflowRuns: async (args: Record<string, unknown>) => {
        reads.push(["actions.listWorkflowRuns", args]);
        return { data: { workflow_runs: workflowRuns } };
      },
    },
  };
  // A listing method is only a token paginate recognizes: { method: "issues.listForRepo" }.
  for (const [group, methods] of Object.entries(LISTS))
    for (const method of methods)
      (rest[group] as Record<string, unknown>)[method] = Object.freeze({
        method: `${group}.${method}`,
      });
  const paginate = async (fn: { method: string }, args: Record<string, unknown>) => {
    reads.push([fn.method, args]);
    return lists[fn.method] ?? [];
  };
  const out = tempDir();
  withEnv({ GITHUB_STEP_SUMMARY: join(out, "summary.md") });
  return {
    api: {
      github: { rest, paginate },
      context: {
        repo: { owner: "o", repo: "r" },
        workflow: "main",
        serverUrl: "https://github.example",
        runId: 42,
        runNumber: 7,
        eventName,
        sha,
        ref,
      },
      core: {
        setOutput: (key: string, value: string) => void (outputs[key] = value),
        notice: (message: string) => void notices.push(message),
        setFailed: (message: string) => void failed.push(message),
        info: (message: string) => void info.push(message),
      },
    },
    writes,
    reads,
    outputs,
    notices,
    failed,
    info,
    summary: () => (existsSync(join(out, "summary.md")) ? readIn(out, "summary.md") : ""),
  };
};
