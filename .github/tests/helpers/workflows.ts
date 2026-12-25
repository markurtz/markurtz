// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Reads every workflow and action under .github/ as data, for the contract tests in
// .github/tests/unit/. Each job and step keeps its file and line, so a failing rule names where
// to look. Nothing here runs a workflow.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Node } from "yaml";

/** Where the workflows and actions live, from the repo root. */
const GITHUB = ".github";

/** A YAML mapping, as plain data. */
export type Data = Readonly<Record<string, unknown>>;

/** One step of a job or a composite action. */
export interface Step {
  /** The workflow or action file, such as `.github/workflows/ci.yml`. */
  readonly file: string;
  /** The job's id, or `runs` for a composite action. */
  readonly job: string;
  /** Its position in the job, from 0. */
  readonly index: number;
  /** The step's line in the file. */
  readonly line: number;
  readonly id?: string | undefined;
  readonly name?: string | undefined;
  readonly uses?: string | undefined;
  readonly run?: string | undefined;
  readonly if?: string | undefined;
  /** The step's `timeout-minutes:`, as written. */
  readonly timeoutMinutes?: unknown;
  /** The step's `continue-on-error:`, as written. */
  readonly continueOnError?: unknown;
  /** The step's `working-directory:`, where its `run` starts. */
  readonly workingDirectory?: string | undefined;
  readonly with: Data;
  readonly env: Data;
  /** The step's `uses:` line as written, comment included, for the pin rule. */
  readonly usesLine?: string | undefined;
  /** The step's `script:` input, for actions/github-script. */
  readonly script?: string | undefined;
}

/** One job of a workflow. */
export interface Job {
  readonly file: string;
  readonly id: string;
  readonly line: number;
  readonly name?: string | undefined;
  /** A reusable workflow the job calls. */
  readonly uses?: string | undefined;
  readonly usesLine?: string | undefined;
  readonly needs: readonly string[];
  readonly if?: string | undefined;
  readonly with: Data;
  readonly permissions?: unknown;
  readonly steps: readonly Step[];
  readonly data: Data;
}

/** A workflow, read whole. */
export interface Workflow {
  readonly file: string;
  readonly text: string;
  readonly data: Data;
  /** Its triggers, by event name. */
  readonly on: Data;
  readonly jobs: readonly Job[];
}

/** A local action, read whole. */
export interface Action {
  readonly file: string;
  /** The folder a `uses: ./` names, such as `.github/actions/setup`. */
  readonly dir: string;
  readonly text: string;
  readonly inputs: Data;
  readonly steps: readonly Step[];
}

const asData = (value: unknown): Data =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Data) : {};

const asString = (value: unknown): string | undefined =>
  typeof value === "string" ? value : value === undefined ? undefined : String(value);

const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : typeof value === "string" ? [value] : [];

/** A node's line, counted from 1. */
const lineOf = (node: Node | null | undefined, lines: LineCounter): number =>
  node?.range ? lines.linePos(node.range[0]).line : 0;

/** The node at a key of a mapping node. */
const child = (node: unknown, key: string | number): Node | undefined => {
  if (isMap(node)) return node.get(key, true) as Node | undefined;
  if (isSeq(node) && typeof key === "number") return node.items[key] as Node | undefined;
  return undefined;
};

/** A file's text and its parsed document, with line positions. */
const parse = (
  text: string,
): { text: string; data: Data; root: Node | undefined; lines: LineCounter } => {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  return { text, data: asData(doc.toJS()), root: doc.contents ?? undefined, lines };
};

/** The steps of a job or a composite action, with their lines. */
const stepsOf = (
  file: string,
  job: string,
  value: unknown,
  node: unknown,
  text: string,
  lines: LineCounter,
): Step[] => {
  const rows = text.split("\n");
  return (Array.isArray(value) ? value : []).map((raw, index) => {
    const s = asData(raw);
    const stepNode = child(node, index);
    const usesNode = child(stepNode, "uses");
    const usesAt = isScalar(usesNode) ? lineOf(usesNode, lines) : 0;
    const w = asData(s["with"]);
    return {
      file,
      job,
      index,
      line: lineOf(stepNode, lines),
      id: asString(s["id"]),
      name: asString(s["name"]),
      uses: asString(s["uses"]),
      run: asString(s["run"]),
      if: asString(s["if"]),
      timeoutMinutes: s["timeout-minutes"],
      continueOnError: s["continue-on-error"],
      workingDirectory: asString(s["working-directory"]),
      with: w,
      env: asData(s["env"]),
      usesLine: usesAt ? rows[usesAt - 1] : undefined,
      script: asString(w["script"]),
    };
  });
};

const files = (dir: string, match: RegExp): string[] =>
  readdirSync(dir)
    .filter((f) => match.test(f))
    .toSorted()
    .map((f) => join(dir, f));

/**
 * Reads one workflow.
 *
 * @param text Its YAML, to check a sample; read from the file when not given.
 */
export const readWorkflow = (file: string, text = readFileSync(file, "utf8")): Workflow => {
  const { data, root, lines } = parse(text);
  const rows = text.split("\n");
  const jobsNode = child(root, "jobs");
  const jobs = Object.entries(asData(data["jobs"])).map(([id, raw]): Job => {
    const j = asData(raw);
    const jobNode = child(jobsNode, id);
    const usesNode = child(jobNode, "uses");
    const usesAt = isScalar(usesNode) ? lineOf(usesNode, lines) : 0;
    return {
      file,
      id,
      line: lineOf(jobNode, lines),
      name: asString(j["name"]),
      uses: asString(j["uses"]),
      usesLine: usesAt ? rows[usesAt - 1] : undefined,
      needs: list(j["needs"]),
      if: asString(j["if"]),
      with: asData(j["with"]),
      permissions: j["permissions"],
      steps: stepsOf(file, id, j["steps"], child(jobNode, "steps"), text, lines),
      data: j,
    };
  });
  return { file, text, data, on: asData(data["on"]), jobs };
};

/**
 * Reads one local action.
 *
 * @param text Its YAML, to check a sample; read from the file when not given.
 */
export const readAction = (file: string, text = readFileSync(file, "utf8")): Action => {
  const { data, root, lines } = parse(text);
  const runs = asData(data["runs"]);
  return {
    file,
    dir: file.replace(/\/action\.ya?ml$/, ""),
    text,
    inputs: asData(data["inputs"]),
    steps: stepsOf(file, "runs", runs["steps"], child(child(root, "runs"), "steps"), text, lines),
  };
};

let everyWorkflow: readonly Workflow[] | undefined;
let everyAction: readonly Action[] | undefined;

/** Every workflow under .github/workflows/, read once: the files don't change under a run. */
export const workflows = (): readonly Workflow[] =>
  (everyWorkflow ??= files(join(GITHUB, "workflows"), /\.ya?ml$/).map((f) => readWorkflow(f)));

/** Every local action under .github/actions/, read once. */
export const actions = (): readonly Action[] =>
  (everyAction ??= readdirSync(join(GITHUB, "actions"))
    .toSorted()
    .flatMap((dir) =>
      files(join(GITHUB, "actions", dir), /^action\.ya?ml$/).map((f) => readAction(f)),
    ));

/** Every step of every workflow job. */
export const jobSteps = (): Step[] => workflows().flatMap((w) => w.jobs.flatMap((j) => j.steps));

/** Every step in every workflow job and every composite action. */
export const allSteps = (): Step[] => [...jobSteps(), ...actions().flatMap((a) => a.steps)];

/** The repo path a local `uses:` names: a called workflow's file or an action's folder. */
export const localPath = (uses: string | undefined): string | undefined =>
  uses?.startsWith("./") ? uses.slice(2) : undefined;

/**
 * The workflow files tied to a set by calls: with `calls`, those the set calls, however far down;
 * with `callers`, those that call into it, however far up. The set itself is included.
 */
export const reachable = (
  all: readonly Workflow[],
  seed: Iterable<string>,
  through: "calls" | "callers",
): Set<string> => {
  const found = new Set(seed);
  for (let grew = true; grew;) {
    grew = false;
    for (const w of all)
      for (const job of w.jobs) {
        const called = localPath(job.uses);
        if (!called) continue;
        const [from, to] = through === "calls" ? [w.file, called] : [called, w.file];
        if (found.has(from) && !found.has(to)) {
          found.add(to);
          grew = true;
        }
      }
  }
  return found;
};

/** A workflow's text without its comments, for a rule that reads names out of it. */
export const uncommented = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .map((line) => line.replace(/\s+#\s.*$/, ""))
    .join("\n");

/** Where a step or job is, for a failure message. */
export const where = (at: {
  readonly file: string;
  readonly line: number;
  readonly name?: string | undefined;
}): string => `${at.file}:${at.line}${at.name ? ` (${at.name})` : ""}`;

/** A workflow's `workflow_call` or `workflow_dispatch` inputs. */
export const inputsOf = (workflow: Workflow, event: "workflow_call" | "workflow_dispatch"): Data =>
  asData(asData(workflow.on[event])["inputs"]);

/** Whether an input has to be given: required, with no default. */
export const isRequired = (input: unknown): boolean => {
  const i = asData(input);
  return i["required"] === true && i["default"] === undefined;
};

/** The text a step runs: its shell, or its github-script. */
export const codeOf = (step: Step): string | undefined => step.run ?? step.script;

/** How many lines a block of code has, not counting blank lines or comments. */
export const codeLines = (code: string): number =>
  code.split("\n").filter((l) => l.trim() && !/^\s*(#|\/\/)/.test(l)).length;
