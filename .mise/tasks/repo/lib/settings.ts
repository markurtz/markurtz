// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Repository settings as code: reads `.github/settings.toml` and checks, compares or applies it.
 *
 * - `check`: the file's shape, offline (`repo:lint`).
 * - `drift`: what differs on GitHub, printed and failing (`repo:scan --settings`). Settings the
 *   token may not read are listed as skipped, not as drift.
 * - `apply`: writes the file to GitHub (`repo:setup --settings`); safe to rerun.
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
  bypass: "admin"[];
  rules: string[];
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
export interface Settings {
  repo: string;
  repository: Table & { security_and_analysis?: Record<string, "enabled" | "disabled"> };
  security: Record<string, boolean>;
  actions: Table & { selected: Table; workflow: Table; retention: { days: number } };
  /** cname: the custom domain. */
  pages: { build_type: "workflow" | "legacy"; cname?: string; https_enforced?: boolean };
  environments: Record<string, Environment>;
  rulesets: Record<string, Ruleset>;
  labels: Label[];
}

// ------------------------------------------------------------------ check

/** Whether a value is missing or a list of strings. */
const strings = (v: unknown): boolean =>
  v === undefined || (Array.isArray(v) && v.every((x) => typeof x === "string"));

/** Lists what is wrong with the file's shape: unknown sections, wrong types, bad values. */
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
    "pages",
    "environments",
    "rulesets",
    "labels",
  ]);
  for (const key of Object.keys(s)) want(known.has(key), `unknown section [${key}]`);
  want(/^[\w.-]+\/[\w.-]+$/.test(s.repo ?? ""), `repo must be "owner/name"`);
  for (const [key, value] of Object.entries(s.security ?? {}))
    want(typeof value === "boolean", `security.${key} must be true or false`);
  want(
    ["workflow", "legacy"].includes(s.pages?.build_type),
    `pages.build_type must be workflow or legacy`,
  );
  want(
    s.pages?.cname === undefined || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s.pages.cname),
    `pages.cname must be a domain name, such as "example.com"`,
  );
  want(
    s.pages?.https_enforced === undefined || typeof s.pages.https_enforced === "boolean",
    "pages.https_enforced must be true or false",
  );
  for (const [name, env] of Object.entries(s.environments ?? {})) {
    for (const key of Object.keys(env))
      want(
        ["branches", "reviewers", "prevent_self_review"].includes(key),
        `environments.${name}.${key} is unknown`,
      );
    want(strings(env.branches), `environments.${name}.branches must be a list of branch names`);
    want(strings(env.reviewers), `environments.${name}.reviewers must be a list of logins`);
    want(
      env.prevent_self_review === undefined || typeof env.prevent_self_review === "boolean",
      `environments.${name}.prevent_self_review must be true or false`,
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
    want(["branch", "tag"].includes(r.target), `rulesets.${name}.target must be branch or tag`);
    want(
      Array.isArray(r.include) && r.include.length > 0,
      `rulesets.${name}.include must list refs`,
    );
    for (const rule of r.rules ?? [])
      want(rules.has(rule), `rulesets.${name}: unknown rule "${rule}"`);
    for (const actor of r.bypass ?? [])
      want(actor === "admin", `rulesets.${name}: bypass may only be "admin"`);
  }
  const topics = s.repository?.["topics"];
  want(
    topics === undefined ||
      (Array.isArray(topics) && topics.every((t) => /^[a-z0-9][a-z0-9-]{0,49}$/.test(String(t)))),
    "repository.topics must be lowercase words joined by hyphens",
  );
  const names = new Set<string>();
  for (const l of s.labels ?? []) {
    want(!names.has(l.name), `label "${l.name}" appears twice`);
    names.add(l.name);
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
 * One REST call. Returns undefined for 404, and throws Forbidden for 403 (this token may not
 * touch it). A 401 is no such skip: the token itself is refused, so every call would be.
 */
export class Forbidden extends Error {}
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
  if (response.status === 404) return undefined;
  if (response.status === 401)
    throw new Error(
      `${method} ${path}: 401: GitHub refused the token (expired or revoked?); renew it, or run gh auth login`,
    );
  if (response.status === 403) throw new Forbidden(`${method} ${path}`);
  if (!response.ok)
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : ((await response.json()) as Json);
};

/** The REST body for one ruleset. */
export const rulesetBody = (name: string, r: Ruleset): Table => {
  const rules: Json[] = r.rules.map((type) => ({ type }));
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
    bypass_actors: r.bypass.map(() => ({
      actor_id: ADMIN_ROLE,
      actor_type: "RepositoryRole",
      bypass_mode: r.target === "branch" ? "pull_request" : "always",
    })),
    rules,
  };
};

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
  const { security_and_analysis: analysis = {}, topics, ...general } = s.repository;
  const list: Section[] = [
    {
      name: "repository",
      want: {
        ...general,
        security_and_analysis: Object.fromEntries(
          Object.entries(analysis).map(([k, status]) => [k, { status }]),
        ),
      },
      read: () => api("GET", r),
      write: () =>
        api("PATCH", r, {
          ...general,
          security_and_analysis: Object.fromEntries(
            Object.entries(analysis).map(([k, status]) => [k, { status }]),
          ),
        }),
    },
  ];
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
  // vulnerability-alerts answers 204 or 404; the others answer { enabled }.
  for (const [key, on] of Object.entries(s.security)) {
    const path = `${r}/${key.replace(/_/g, "-")}`;
    list.push({
      name: `security.${key}`,
      want: on,
      read: async () => {
        const live = await api("GET", path);
        if (key === "vulnerability_alerts") return live !== undefined;
        return (live as Table | undefined)?.["enabled"] ?? false;
      },
      write: () => api(on ? "PUT" : "DELETE", path),
    });
  }
  const { selected, workflow, retention, ...permissions } = s.actions;
  for (const [name, path, want] of [
    ["actions", "permissions", permissions],
    ["actions.selected", "permissions/selected-actions", selected],
    ["actions.workflow", "permissions/workflow", workflow],
    ["actions.retention", "permissions/artifact-and-log-retention", retention],
  ] as const) {
    list.push({
      name,
      want: want as Json,
      read: () => api("GET", `${r}/actions/${path}`),
      write: () => api("PUT", `${r}/actions/${path}`, want as Json),
    });
  }
  list.push({
    name: "pages",
    want: s.pages,
    read: () => api("GET", `${r}/pages`),
    write: async () => {
      // Creating a site ignores its domain and HTTPS setting, so the update below sets them.
      if ((await api("GET", `${r}/pages`)) === undefined)
        await api("POST", `${r}/pages`, { build_type: s.pages.build_type });
      await api("PUT", `${r}/pages`, s.pages);
    },
  });
  for (const [name, env] of Object.entries(s.environments)) {
    const path = `${r}/environments/${encodeURIComponent(name)}`;
    const reviewers = env.reviewers ?? [];
    list.push({
      name: `environments.${name}`,
      want: {
        reviewers: [...reviewers].toSorted(),
        branches: [...(env.branches ?? [])].toSorted(),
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
        return {
          reviewers: people.map((p) => (p["reviewer"] as Table)["login"] as string).toSorted(),
          branches: ((policies?.["branch_policies"] as Table[] | undefined) ?? [])
            .map((p) => p["name"] as string)
            .toSorted(),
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
  for (const [name, ruleset] of Object.entries(s.rulesets)) {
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
  for (const label of s.labels) {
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
  // A list's entries are matched by place, such as a ruleset's rules or its bypass list.
  if (Array.isArray(want) || Array.isArray(live))
    return Array.isArray(want) && Array.isArray(live) && want.length === live.length
      ? want.flatMap((value, i) => hidden(value, live[i] as Json, `${at}[${i}]`))
      : [];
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

/** Whether Renovate has opened its dashboard issue or onboarding PR. */
export const renovateActive = async (repo: string): Promise<boolean> => {
  const open =
    ((await api("GET", `/repos/${repo}/issues?state=open&per_page=100`)) as Table[] | undefined) ??
    [];
  return open.some((i) =>
    ["Dependency Dashboard", "Configure Renovate"].includes(String(i["title"])),
  );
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
