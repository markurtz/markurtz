// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Repository settings as code: reads `.github/settings.toml` and checks, compares or applies it.
 *
 * - `check`: the file's shape, offline (`repo:lint`).
 * - `drift`: what differs on GitHub, printed and failing (`repo:scan --settings`): a setting
 *   the file sets, and a label, ruleset or environment GitHub has that the file does not name.
 *   Settings the token may not read are listed as skipped, not as drift.
 * - `apply`: writes the file to GitHub (`repo:setup --settings`); safe to rerun. It fails when
 *   GitHub refused any write, so "applied" is only ever said of what was written.
 *
 * `drift` and `apply` also say when Renovate (Mend's app) is not installed. They call the REST API
 * with GH_TOKEN, GITHUB_TOKEN or `gh auth token`; `apply` needs an admin.
 *
 * Usage: `node .mise/tasks/repo/lib/settings.ts check|drift|apply`
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "smol-toml";

export const FILE = ".github/settings.toml";
export const API = "https://api.github.com";
/** GitHub's built-in admin role, as a ruleset bypass actor. */
export const ADMIN_ROLE = 5;
/** The GitHub Actions app: required checks must come from it. */
export const ACTIONS_APP = 15368;
export const RENOVATE_HINT =
  "Renovate is not installed: install https://github.com/apps/renovate (choose All repositories)";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Table = Record<string, Json>;

export interface Ruleset {
  target: "branch" | "tag";
  include: string[];
  exclude?: string[];
  bypass?: "admin"[];
  rules?: string[];
  required_status_checks?: string[];
  strict?: boolean;
  pull_request?: Table;
}
export interface Environment {
  branches?: string[];
  reviewers?: string[];
  prevent_self_review?: boolean;
}
export interface Label {
  name: string;
  color: string;
  description: string;
}
/** The file. Only `repo` is needed: a section left out is not managed. */
export interface Settings {
  repo: string;
  repository?: Table & { security_and_analysis?: Record<string, "enabled" | "disabled"> };
  security?: Record<string, boolean>;
  actions?: Table & { selected?: Table; workflow?: Table; retention?: { days: number } };
  environments?: Record<string, Environment>;
  rulesets?: Record<string, Ruleset>;
  labels?: Label[];
}

// ------------------------------------------------------------------ check

/** Whether a value is missing or a list of strings. */
const strings = (v: unknown): boolean =>
  v === undefined || (Array.isArray(v) && v.every((x) => typeof x === "string"));

/** Whether a value is missing or a table (not a list). */
const table = (v: unknown): boolean =>
  v === undefined || (v !== null && typeof v === "object" && !Array.isArray(v));

/**
 * Lists what is wrong with the file's shape: unknown sections, wrong types, bad values. Whatever
 * `sections` reads is checked here first, so a file that passes is one `drift` and `apply` can
 * read.
 */
export const check = (s: Settings): string[] => {
  const found: string[] = [];
  const want = (ok: boolean, message: string): void => {
    if (!ok) found.push(message);
  };
  const known = new Set([
    "repo",
    "repository",
    "security",
    "actions",
    "environments",
    "rulesets",
    "labels",
  ]);
  for (const key of Object.keys(s)) want(known.has(key), `unknown section [${key}]`);
  want(/^[\w.-]+\/[\w.-]+$/.test(s.repo ?? ""), `repo must be "owner/name"`);
  // A section of the wrong kind is named once, and nothing inside it is read.
  const tables = ["repository", "security", "actions", "environments", "rulesets"] as const;
  for (const key of tables) want(table(s[key]), `[${key}] must be a table`);
  const labels = s.labels as unknown;
  want(
    labels === undefined || (Array.isArray(labels) && labels.every((l) => l && table(l))),
    "labels must be a list of [[labels]] tables",
  );
  if (found.some((message) => / must be a (?:table|list)/.test(message))) return found;

  want(
    table(s.repository?.security_and_analysis),
    "[repository.security_and_analysis] must be a table",
  );
  for (const [key, value] of Object.entries(s.repository?.security_and_analysis ?? {}))
    want(
      value === "enabled" || value === "disabled",
      `repository.security_and_analysis.${key} must be "enabled" or "disabled"`,
    );
  for (const [key, value] of Object.entries(s.security ?? {}))
    want(typeof value === "boolean", `security.${key} must be true or false`);
  for (const key of ["selected", "workflow", "retention"] as const)
    want(
      s.actions?.[key] === undefined || table(s.actions[key]),
      `[actions.${key}] must be a table`,
    );
  const retention = s.actions?.retention as unknown;
  want(
    retention === undefined || !table(retention) || Number.isInteger((retention as Table)["days"]),
    "actions.retention.days must be a whole number of days",
  );
  for (const [name, env] of Object.entries(s.environments ?? {})) {
    if (!env || !table(env)) {
      want(false, `[environments.${name}] must be a table`);
      continue;
    }
    for (const key of Object.keys(env))
      want(
        ["branches", "reviewers", "prevent_self_review"].includes(key),
        `environments.${name}.${key} is unknown`,
      );
    want(strings(env.branches), `environments.${name}.branches must be a list of branch names`);
    // No list lets every branch deploy; an empty one would let none, which no one means.
    want(
      !Array.isArray(env.branches) || env.branches.length > 0,
      `environments.${name}.branches lists no branch, so nothing could deploy: name the branches, or leave it out to allow every branch`,
    );
    want(strings(env.reviewers), `environments.${name}.reviewers must be a list of logins`);
    want(
      env.prevent_self_review === undefined || typeof env.prevent_self_review === "boolean",
      `environments.${name}.prevent_self_review must be true or false`,
    );
    // GitHub answers it back only inside the reviewers rule, so alone it would read as drift
    // after every apply.
    want(
      env.prevent_self_review !== true || (env.reviewers ?? []).length > 0,
      `environments.${name}.prevent_self_review needs a reviewer: GitHub keeps it only as part of the reviewers rule`,
    );
  }
  const rules = new Set([
    "creation",
    "update",
    "deletion",
    "non_fast_forward",
    "required_linear_history",
  ]);
  for (const [name, r] of Object.entries(s.rulesets ?? {})) {
    if (!r || !table(r)) {
      want(false, `[rulesets.${name}] must be a table`);
      continue;
    }
    want(["branch", "tag"].includes(r.target), `rulesets.${name}.target must be branch or tag`);
    want(
      Array.isArray(r.include) && r.include.length > 0 && strings(r.include),
      `rulesets.${name}.include must list refs`,
    );
    want(strings(r.exclude), `rulesets.${name}.exclude must be a list of refs`);
    want(strings(r.rules), `rulesets.${name}.rules must be a list of rule names`);
    want(strings(r.bypass), `rulesets.${name}.bypass must be a list`);
    for (const rule of strings(r.rules) ? (r.rules ?? []) : [])
      want(rules.has(rule), `rulesets.${name}: unknown rule "${rule}"`);
    for (const actor of strings(r.bypass) ? (r.bypass ?? []) : [])
      want(actor === "admin", `rulesets.${name}: bypass may only be "admin"`);
    want(
      strings(r.required_status_checks),
      `rulesets.${name}.required_status_checks must be a list of check names`,
    );
    want(
      r.strict === undefined || typeof r.strict === "boolean",
      `rulesets.${name}.strict must be true or false`,
    );
    want(table(r.pull_request), `rulesets.${name}.pull_request must be a table`);
  }
  const topics = s.repository?.["topics"];
  want(
    topics === undefined ||
      (Array.isArray(topics) &&
        topics.every((t) => typeof t === "string" && /^[a-z0-9][a-z0-9-]{0,49}$/.test(t))),
    "repository.topics must be lowercase words joined by hyphens",
  );
  // GitHub's label names ignore case: "Bug" and "bug" are one label.
  const names = new Set<string>();
  for (const l of s.labels ?? []) {
    if (typeof l.name !== "string" || l.name === "") {
      want(false, "a label has no name");
      continue;
    }
    want(!names.has(l.name.toLowerCase()), `label "${l.name}" appears twice`);
    names.add(l.name.toLowerCase());
    want(
      /^[0-9a-f]{6}$/.test(l.color ?? ""),
      `label "${l.name}": color must be six lowercase hex digits`,
    );
    want(typeof l.description === "string", `label "${l.name}" needs a description`);
  }
  return found;
};

// ------------------------------------------------------------------ GitHub

/** gh's token, asked for once a run (each call would start gh again), with the PATH it came from. */
let fromGh: { path: string | undefined; token: string } | undefined;

export const token = (): string => {
  const fromEnv = process.env["GH_TOKEN"] || process.env["GITHUB_TOKEN"];
  if (fromEnv) return fromEnv;
  try {
    const path = process.env["PATH"];
    if (fromGh === undefined || fromGh.path !== path)
      fromGh = { path, token: execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim() };
    return fromGh.token;
  } catch {
    throw new Error("No GitHub token: set GH_TOKEN, or install gh and run `gh auth login`");
  }
};

/**
 * One REST call. A read returns undefined for 404 (it does not exist yet); a write that gets a
 * 404 throws, since GitHub answers 404 for a repository or setting the token may not see, and
 * nothing was written. Throws Forbidden for 403 (this token may not touch it), unless the 403
 * is a rate limit, which is a failure like a 429. A 401 is no such skip: the token itself is
 * refused, so every call would be.
 */
export class Forbidden extends Error {}

/** Whether a 403 or 429 is GitHub's rate limit rather than a missing permission. */
const rateLimited = (response: Response, text: string): boolean =>
  response.status === 429 ||
  response.headers.get("x-ratelimit-remaining") === "0" ||
  response.headers.has("retry-after") ||
  /rate limit/i.test(text);
export const api = async (method: string, path: string, body?: Json): Promise<Json | undefined> => {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token()}`,
      "x-github-api-version": "2022-11-28",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (response.status === 404) {
    if (method === "GET") return undefined;
    throw new Error(
      `${method} ${path}: 404: nothing was written: GitHub has no such repository or setting, or this token may not see it`,
    );
  }
  if (response.status === 401)
    throw new Error(
      `${method} ${path}: 401: GitHub refused the token (expired or revoked?); renew it, or run gh auth login`,
    );
  if (response.status === 403 || response.status === 429) {
    const text = await response.text();
    if (rateLimited(response, text)) {
      const wait = response.headers.get("retry-after");
      throw new Error(
        `${method} ${path}: ${response.status}: GitHub's rate limit was reached${wait ? `; try again in ${wait} s` : "; try again later"}`,
      );
    }
    // A 429 is always the rate limit, so what is left is a 403: not this token's to touch.
    throw new Forbidden(`${method} ${path}`);
  }
  if (!response.ok)
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  // A write may answer with no body at all, with or without a 204.
  const text = await response.text();
  return text ? (JSON.parse(text) as Json) : null;
};

/** The REST body for one ruleset. */
export const rulesetBody = (name: string, r: Ruleset): Table => {
  const rules: Json[] = (r.rules ?? []).map((type) => ({ type }));
  if (r.required_status_checks)
    rules.push({
      type: "required_status_checks",
      parameters: {
        strict_required_status_checks_policy: r.strict ?? false,
        required_status_checks: r.required_status_checks.map((context) => ({
          context,
          integration_id: ACTIONS_APP,
        })),
      },
    });
  if (r.pull_request)
    rules.push({
      type: "pull_request",
      parameters: {
        dismiss_stale_reviews_on_push: false,
        require_code_owner_review: false,
        require_last_push_approval: false,
        required_review_thread_resolution: false,
        ...r.pull_request,
      },
    });
  return {
    name,
    target: r.target,
    enforcement: "active",
    conditions: { ref_name: { include: r.include, exclude: r.exclude ?? [] } },
    bypass_actors: (r.bypass ?? []).map(() => ({
      actor_id: ADMIN_ROLE,
      actor_type: "RepositoryRole",
      bypass_mode: r.target === "branch" ? "pull_request" : "always",
    })),
    rules,
  };
};

/** The [security] settings whose read answers { enabled } on or off, never a 404 for off. */
const ALWAYS_ANSWERS = new Set(["private_vulnerability_reporting"]);

/** Everything settings.toml manages, as GitHub reports it, for `drift` to compare. */
export interface Section {
  name: string;
  /** What the file wants, in the API's shape. */
  want: Json;
  /** Reads the live value; undefined when it does not exist yet. */
  read: () => Promise<Json | undefined>;
  /** Writes `want`. */
  write: () => Promise<unknown>;
}

export const sections = async (s: Settings): Promise<Section[]> => {
  const r = `/repos/${s.repo}`;
  const { security_and_analysis: analysis = {}, topics, ...general } = s.repository ?? {};
  const list: Section[] = [];
  if (s.repository) {
    // What GitHub should hold is also what is sent to it.
    const want = {
      ...general,
      security_and_analysis: Object.fromEntries(
        Object.entries(analysis).map(([k, status]) => [k, { status }]),
      ),
    };
    list.push({
      name: "repository",
      want,
      read: () => api("GET", r),
      write: () => api("PATCH", r, want),
    });
  }
  // Topics have their own endpoint; GitHub keeps them sorted.
  if (Array.isArray(topics)) {
    const names = (topics as string[]).toSorted();
    list.push({
      name: "repository.topics",
      want: names,
      read: async () => ((await api("GET", `${r}/topics`)) as Table | undefined)?.["names"],
      write: () => api("PUT", `${r}/topics`, { names }),
    });
  }
  // A 404 is how GitHub says off for vulnerability-alerts (204 when on), for
  // automated-security-fixes (Dependabot not enabled) and for immutable-releases (not enabled).
  // Only private-vulnerability-reporting always answers { enabled }, so a 404 from it is a
  // setting this token may not see, never one that is off.
  for (const [key, on] of Object.entries(s.security ?? {})) {
    const path = `${r}/${key.replace(/_/g, "-")}`;
    list.push({
      name: `security.${key}`,
      want: on,
      read: async () => {
        const live = await api("GET", path);
        if (key === "vulnerability_alerts") return live !== undefined;
        if (live === undefined && ALWAYS_ANSWERS.has(key)) throw new Forbidden(`GET ${path}`);
        return (live as Table | undefined)?.["enabled"] ?? false;
      },
      write: () => api(on ? "PUT" : "DELETE", path),
    });
  }
  const { selected, workflow, retention, ...permissions } = s.actions ?? {};
  for (const [name, path, want] of [
    ["actions", "permissions", s.actions && permissions],
    ["actions.selected", "permissions/selected-actions", selected],
    ["actions.workflow", "permissions/workflow", workflow],
    ["actions.retention", "permissions/artifact-and-log-retention", retention],
  ] as const) {
    if (want === undefined) continue;
    list.push({
      name,
      want: want as Json,
      read: () => api("GET", `${r}/actions/${path}`),
      write: () => api("PUT", `${r}/actions/${path}`, want as Json),
    });
  }
  for (const [name, env] of Object.entries(s.environments ?? {})) {
    const path = `${r}/environments/${encodeURIComponent(name)}`;
    const reviewers = env.reviewers ?? [];
    list.push({
      name: `environments.${name}`,
      want: {
        reviewers: [...reviewers].toSorted(),
        // No list is every branch (null), which is not the same as a list that names none.
        branches: env.branches ? [...env.branches].toSorted() : null,
        prevent_self_review: env.prevent_self_review ?? false,
      },
      read: async () => {
        const live = (await api("GET", path)) as Table | undefined;
        if (!live) return undefined;
        const rules = (live["protection_rules"] as Table[] | undefined) ?? [];
        const people = rules.flatMap((rule) => (rule["reviewers"] as Table[] | undefined) ?? []);
        const policies = (await api("GET", `${path}/deployment-branch-policies`)) as
          | Table
          | undefined;
        const policy = live["deployment_branch_policy"] as Table | null | undefined;
        const named = ((policies?.["branch_policies"] as Table[] | undefined) ?? [])
          .map((p) => p["name"] as string)
          .toSorted();
        return {
          reviewers: people.map((p) => (p["reviewer"] as Table)["login"] as string).toSorted(),
          // Every branch, only protected ones, or the ones named (an older answer without the
          // policy is read from the names alone).
          branches:
            policy === null
              ? null
              : policy?.["protected_branches"] === true
                ? "protected branches"
                : policy === undefined && named.length === 0
                  ? null
                  : named,
          prevent_self_review: rules.some((rule) => rule["prevent_self_review"] === true),
        };
      },
      write: async () => {
        const ids = await Promise.all(
          reviewers.map(async (login) => {
            const user = (await api("GET", `/users/${encodeURIComponent(login)}`)) as
              | Table
              | undefined;
            if (!user) throw new Error(`environments.${name}: reviewer ${login} is no GitHub user`);
            return { type: "User", id: user["id"] };
          }),
        );
        await api("PUT", path, {
          reviewers: ids as Json,
          prevent_self_review: env.prevent_self_review ?? false,
          deployment_branch_policy: env.branches
            ? { protected_branches: false, custom_branch_policies: true }
            : null,
        });
        const live = (await api("GET", `${path}/deployment-branch-policies`)) as Table | undefined;
        const policies = (live?.["branch_policies"] as Table[] | undefined) ?? [];
        const have = new Set(policies.map((p) => p["name"]));
        const wanted = new Set(env.branches ?? []);
        // A branch taken out of the file loses its policy, so it may no longer deploy.
        for (const policy of policies)
          if (!wanted.has(String(policy["name"])))
            await api("DELETE", `${path}/deployment-branch-policies/${String(policy["id"])}`);
        for (const branch of env.branches ?? [])
          if (!have.has(branch))
            await api("POST", `${path}/deployment-branch-policies`, {
              name: branch,
              type: "branch",
            });
      },
    });
  }
  // The rulesets are listed inside each section's read or write, where a token that may not
  // list them is reported as skipped like any other section.
  // Listed once, until a write makes a new one.
  let listed: Promise<Table[] | undefined> | undefined;
  const idOf = async (name: string): Promise<Json | undefined> => {
    listed ??= api("GET", `${r}/rulesets`) as Promise<Table[] | undefined>;
    try {
      return ((await listed) ?? []).find((x) => x["name"] === name)?.["id"];
    } catch (error) {
      listed = undefined;
      throw error;
    }
  };
  for (const [name, ruleset] of Object.entries(s.rulesets ?? {})) {
    const want = rulesetBody(name, ruleset);
    list.push({
      name: `rulesets.${name}`,
      want,
      read: async () => {
        const id = await idOf(name);
        return id === undefined ? undefined : api("GET", `${r}/rulesets/${String(id)}`);
      },
      write: async () => {
        const id = await idOf(name);
        if (id !== undefined) return api("PUT", `${r}/rulesets/${String(id)}`, want);
        listed = undefined;
        return api("POST", `${r}/rulesets`, want);
      },
    });
  }
  for (const label of s.labels ?? []) {
    const path = `${r}/labels/${encodeURIComponent(label.name)}`;
    list.push({
      name: `label ${label.name}`,
      want: { ...label },
      read: () => api("GET", path),
      write: async () =>
        (await api("GET", path)) === undefined
          ? api("POST", `${r}/labels`, { ...label })
          : api("PATCH", path, {
              new_name: label.name,
              color: label.color,
              description: label.description,
            }),
    });
  }
  return list;
};

/**
 * The fields `want` sets that GitHub left out of `live`. GitHub omits a field the token may not
 * read (a repository's merge settings, a ruleset's bypass list) rather than refusing the call.
 */
export const hidden = (want: Json, live: Json | undefined, at = ""): string[] => {
  if (want === null || typeof want !== "object") return [];
  if (live === null || typeof live !== "object") return [];
  // A list's entries that have a type, such as a ruleset's rules, are matched by it, since
  // GitHub lists them in its own order; the rest by place, such as a bypass list.
  if (Array.isArray(want) || Array.isArray(live)) {
    if (!Array.isArray(want) || !Array.isArray(live) || want.length !== live.length) return [];
    const typeOf = (value: Json | undefined): Json | undefined =>
      value !== null && typeof value === "object" && !Array.isArray(value)
        ? value["type"]
        : undefined;
    return want.flatMap((value, i) => {
      const type = typeOf(value);
      const match = type === undefined ? live[i] : live.find((item) => typeOf(item) === type);
      return match === undefined ? [] : hidden(value, match, `${at}[${i}]`);
    });
  }
  return Object.entries(want).flatMap(([key, value]) => {
    const path = at ? `${at}.${key}` : key;
    const inner = (live as Table)[key];
    return inner === undefined ? [path] : hidden(value, inner, path);
  });
};

/**
 * The places where `live` differs from `want`, comparing only what `want` sets. A field GitHub
 * left out is not a difference: `hidden` lists those.
 */
export const differences = (want: Json, live: Json | undefined, at = ""): string[] => {
  const changed = (): string[] => [
    `${at ? `${at}: ` : ""}${JSON.stringify(live)} → ${JSON.stringify(want)}`,
  ];
  if (want !== null && typeof want === "object" && !Array.isArray(want)) {
    if (live === null || typeof live !== "object" || Array.isArray(live))
      return [`${at || "it"} is missing`];
    return Object.entries(want).flatMap(([key, value]) =>
      (live as Table)[key] === undefined
        ? []
        : differences(value, (live as Table)[key], at ? `${at}.${key}` : key),
    );
  }
  if (Array.isArray(want)) {
    if (!Array.isArray(live) || want.length !== live.length) return changed();
    const ordered = want.flatMap((value, i) => differences(value, live[i], `${at}[${i}]`));
    if (ordered.length === 0) return [];
    // GitHub may list the same entries in another order: match each to a live one.
    const left = [...live];
    for (const value of want) {
      const i = left.findIndex((item) => differences(value, item).length === 0);
      if (i < 0) return ordered;
      left.splice(i, 1);
    }
    return [];
  }
  return JSON.stringify(want) === JSON.stringify(live) ? [] : changed();
};

/** Renovate's app, as the author of its issues and pull requests. */
export const RENOVATE_BOT = "renovate[bot]";

/**
 * Whether Renovate has opened its dashboard issue or onboarding PR. Only its own open issues
 * are asked for, so another author's issue with the same title does not count, and the first
 * page holds them however many issues the repo has.
 */
export const renovateActive = async (repo: string): Promise<boolean> => {
  const open =
    ((await api(
      "GET",
      `/repos/${repo}/issues?state=open&creator=${encodeURIComponent(RENOVATE_BOT)}&per_page=100`,
    )) as Table[] | undefined) ?? [];
  return open.some((i) =>
    ["Dependency Dashboard", "Configure Renovate"].includes(String(i["title"])),
  );
};

/** Every page of a list, 100 at a time. `pick` takes the list out of an answer that wraps it. */
const everyPage = async (
  path: string,
  pick: (page: Json) => Json | undefined = (page) => page,
): Promise<Table[]> => {
  const all: Table[] = [];
  /* oxlint-disable no-await-in-loop -- a page at a time: the next is asked for only if this one was full */
  for (let page = 1; ; page += 1) {
    const answer = await api(
      "GET",
      `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`,
    );
    const items = (answer === undefined ? [] : (pick(answer) ?? [])) as Table[];
    all.push(...items);
    if (items.length < 100) return all;
  }
  /* oxlint-enable no-await-in-loop */
};

/** The names in a live list that the file does not hold; `fold` compares them without case. */
const beyond = (live: Table[], mine: string[], fold = false): string[] => {
  const key = (name: string): string => (fold ? name.toLowerCase() : name);
  const have = new Set(mine.map(key));
  return live.map((item) => String(item["name"])).filter((name) => !have.has(key(name)));
};

/** A kind of thing GitHub may hold that the file does not name, for `drift`. */
export interface Extras {
  name: string;
  /** The names on GitHub that the file leaves out. */
  read: () => Promise<string[]>;
}

/**
 * The labels, rulesets and environments on GitHub that the file does not name: `sections`
 * compares only what the file sets, so one added by hand would otherwise never show. Label names
 * are compared without case, as GitHub does.
 */
export const extras = (s: Settings): Extras[] => {
  const r = `/repos/${s.repo}`;
  return [
    {
      name: "label",
      read: async () =>
        beyond(
          await everyPage(`${r}/labels`),
          (s.labels ?? []).map((l) => l.name),
          true,
        ),
    },
    {
      name: "ruleset",
      // Only this repository's own: one from the organization is not the file's to name.
      read: async () =>
        beyond(
          await everyPage(`${r}/rulesets?includes_parents=false`),
          Object.keys(s.rulesets ?? {}),
        ),
    },
    {
      name: "environment",
      read: async () =>
        beyond(
          await everyPage(`${r}/environments`, (page) => (page as Table)["environments"]),
          Object.keys(s.environments ?? {}),
        ),
    },
  ];
};

// ------------------------------------------------------------------ main

export const main = async (mode: string, file: string = FILE): Promise<number> => {
  const settings = parse(readFileSync(file, "utf8")) as unknown as Settings;
  const problems = check(settings);
  for (const p of problems) console.error(`${file}: ${p}`);
  if (problems.length > 0 || mode === "check") return problems.length > 0 ? 1 : 0;

  let drift = 0;
  let skipped = 0;
  const all = await sections(settings);
  // One section at a time, in the file's order: environments before rulesets, and
  // GitHub's rate limits stay far off.
  /* oxlint-disable no-await-in-loop */
  for (const section of all) {
    try {
      if (mode === "apply") {
        await section.write();
        console.log(`applied ${section.name}`);
        continue;
      }
      const live = await section.read();
      const found = live === undefined ? ["missing on GitHub"] : differences(section.want, live);
      for (const d of found) console.error(`drift: ${section.name}: ${d}`);
      const unread = live === undefined ? [] : hidden(section.want, live);
      if (unread.length > 0)
        console.log(`skipped ${section.name}: ${unread.join(", ")}: the token may not read them`);
      drift += found.length;
    } catch (error) {
      if (!(error instanceof Forbidden)) throw error;
      skipped += 1;
      console.log(
        `skipped ${section.name}: the token may not ${mode === "apply" ? "write" : "read"} it`,
      );
    }
  }
  /* oxlint-enable no-await-in-loop */
  // A token that may touch nothing checked nothing: that is no pass.
  if (all.length > 0 && skipped === all.length) {
    console.error(
      `settings: the token may not ${mode === "apply" ? "write" : "read"} any setting, so nothing was ${mode === "apply" ? "applied" : "compared"}`,
    );
    return 1;
  }
  // What GitHub holds that the file does not name is drift too. apply never removes it: a label
  // or ruleset is taken off by hand, or added to the file.
  if (mode === "drift")
    /* oxlint-disable no-await-in-loop */
    for (const kind of extras(settings)) {
      try {
        for (const name of await kind.read()) {
          console.error(
            `drift: ${kind.name} ${name}: on GitHub but not in ${file}: add it to the file, or remove it on GitHub`,
          );
          drift += 1;
        }
      } catch (error) {
        if (!(error instanceof Forbidden)) throw error;
        console.log(`skipped the ${kind.name}s on GitHub: the token may not list them`);
      }
    }
  /* oxlint-enable no-await-in-loop */
  try {
    if (!(await renovateActive(settings.repo))) {
      console.error(mode === "apply" ? RENOVATE_HINT : `drift: ${RENOVATE_HINT}`);
      if (mode === "drift") drift += 1;
    }
  } catch (error) {
    if (!(error instanceof Forbidden)) throw error;
    console.log("skipped the Renovate check: the token may not read issues");
  }
  if (mode === "drift") console.log(`${drift} difference(s) from ${file}`);
  // A partly applied file is no success: what was refused is still as it was on GitHub.
  if (mode === "apply" && skipped > 0) {
    console.error(
      `settings: ${skipped} of ${all.length} settings were not applied: the token may not write them`,
    );
    return 1;
  }
  return drift > 0 ? 1 : 0;
};

/** The command line: `settings.ts check|drift|apply`. Returns the exit code. */
export const cli = async (mode: string): Promise<number> => {
  if (!["check", "drift", "apply"].includes(mode)) {
    console.error("usage: node .mise/tasks/repo/lib/settings.ts check|drift|apply");
    return 2;
  }
  try {
    return await main(mode);
  } catch (error) {
    console.error(`settings: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await cli(process.argv[2] ?? "");
