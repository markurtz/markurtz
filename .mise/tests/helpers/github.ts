// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A fake GitHub REST API on MSW, for the settings script: no test calls GitHub.
// It keeps what is written and answers reads the way GitHub does for the endpoints the script
// uses: a 404 for what doesn't exist (and for every call to a repository the token may not see),
// topics as `{ names }`, environments with their rules and branch policies, the lists of labels,
// rulesets and environments, and Renovate's own issues.
import { http, HttpResponse, type JsonBodyType } from "msw";
import { server } from "@markurtz/testing/setup-node";

type Json = JsonBodyType;
type Table = Record<string, unknown>;

/** One request the fake answered. */
export interface Call {
  readonly method: string;
  readonly path: string;
  readonly body?: unknown;
}

/** The fake's state, and every request it answered. */
export interface FakeGitHub {
  readonly store: Map<string, unknown>;
  readonly calls: Call[];
  /** Paths that answer 403, as for a token without the scope. */
  readonly forbidden: Set<string>;
  /** Paths that answer 404 to every call, reads and writes, and so does anything under them. */
  readonly missing: Set<string>;
  /** Renovate's open issue titles, for the Renovate check. */
  issues: string[];
}

const USERS: Readonly<Record<string, number>> = { markurtz: 12499095 };

const json = (value: unknown): Response => HttpResponse.json(value as Json);

/** Starts a fake GitHub for the rest of the test. */
export const fakeGitHub = (): FakeGitHub => {
  const gh: FakeGitHub = {
    store: new Map(),
    calls: [],
    forbidden: new Set(),
    missing: new Set(),
    issues: [],
  };
  /** What is stored one level under a path, such as each label under /labels. */
  const under = (folder: string): Table[] =>
    [...gh.store]
      .filter(([p]) => p.startsWith(`${folder}/`) && !p.slice(folder.length + 1).includes("/"))
      .map(([, v]) => v as Table);
  let nextId = 1;
  const rulesets = (repo: string): Table[] =>
    [...gh.store].filter(([p]) => p.startsWith(`${repo}/rulesets/`)).map(([, v]) => v as Table);
  server.use(
    http.all("https://api.github.com/*", async ({ request }) => {
      const url = new URL(request.url);
      const path = decodeURIComponent(url.pathname);
      const body =
        request.method === "GET" || request.method === "DELETE"
          ? undefined
          : await request.json().catch(() => undefined);
      gh.calls.push({ method: request.method, path, ...(body === undefined ? {} : { body }) });
      if (gh.forbidden.has(path)) return new HttpResponse(null, { status: 403 });
      if ([...gh.missing].some((gone) => path === gone || path.startsWith(`${gone}/`)))
        return new HttpResponse(null, { status: 404 });
      const repo = /^\/repos\/[^/]+\/[^/]+/.exec(path)?.[0] ?? "";
      if (request.method === "GET") {
        if (path.startsWith("/users/")) {
          const id = USERS[path.slice(7)];
          return id ? json({ id }) : new HttpResponse(null, { status: 404 });
        }
        // Only Renovate's own issues are kept, so a read that names no author finds none.
        if (path === `${repo}/issues`)
          return json(
            url.searchParams.get("creator") === "renovate[bot]"
              ? gh.issues.map((title) => ({ title }))
              : [],
          );
        if (path === `${repo}/labels`) return json(under(path));
        if (path === `${repo}/environments`)
          return json({
            environments: [...gh.store.keys()]
              .filter((p) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes("/"))
              .map((p) => ({ name: p.slice(path.length + 1) })),
          });
        if (path === `${repo}/rulesets`)
          return json(rulesets(repo).map((r) => ({ id: r["id"], name: r["name"] })));
        if (path.endsWith("/deployment-branch-policies"))
          return json({ branch_policies: (gh.store.get(path) as Table[] | undefined) ?? [] });
        const found = gh.store.get(path);
        // This one answers whether it is on, never a 404, to a token that may see it; the
        // other security settings answer 404 when off.
        if (found === undefined && path.endsWith("/private-vulnerability-reporting"))
          return json({ enabled: false });
        if (found === undefined) return new HttpResponse(null, { status: 404 });
        return found === null ? new HttpResponse(null, { status: 204 }) : json(found);
      }
      if (request.method === "DELETE") {
        const policy = /^(.*\/deployment-branch-policies)\/(\d+)$/.exec(path);
        if (policy) {
          const [, list = "", id] = policy;
          gh.store.set(
            list,
            ((gh.store.get(list) as Table[] | undefined) ?? []).filter(
              (p) => String(p["id"]) !== id,
            ),
          );
          return new HttpResponse(null, { status: 204 });
        }
        gh.store.delete(path);
        return new HttpResponse(null, { status: 204 });
      }
      const b = (body ?? {}) as Table;
      if (request.method === "POST") {
        if (path === `${repo}/rulesets`) {
          const id = nextId++;
          gh.store.set(`${repo}/rulesets/${id}`, { ...b, id });
        } else if (path === `${repo}/labels`)
          gh.store.set(`${repo}/labels/${String(b["name"])}`, b);
        else if (path.endsWith("/deployment-branch-policies"))
          gh.store.set(path, [
            ...((gh.store.get(path) as Table[] | undefined) ?? []),
            { id: nextId++, name: b["name"] },
          ]);
        else gh.store.set(path, b);
        return json(b);
      }
      // PUT and PATCH.
      if (path.endsWith("/topics")) gh.store.set(path, { names: b["names"] });
      else if (
        /\/(vulnerability-alerts|automated-security-fixes|private-vulnerability-reporting|immutable-releases)$/.test(
          path,
        )
      )
        gh.store.set(path, path.endsWith("vulnerability-alerts") ? null : { enabled: true });
      else if (path.includes("/environments/")) {
        const logins = Object.fromEntries(Object.entries(USERS).map(([k, v]) => [v, k]));
        const reviewers = ((b["reviewers"] as Table[] | undefined) ?? []).map((r) => ({
          reviewer: { login: logins[Number(r["id"])] },
        }));
        gh.store.set(path, {
          // The self-review rule is part of the reviewers rule, so with no reviewer there is none.
          protection_rules: reviewers.length
            ? [
                {
                  type: "required_reviewers",
                  prevent_self_review: b["prevent_self_review"] === true,
                  reviewers,
                },
              ]
            : [],
          deployment_branch_policy: b["deployment_branch_policy"] ?? null,
        });
      } else if (path.includes("/labels/"))
        gh.store.set(path, {
          name: b["new_name"],
          color: b["color"],
          description: b["description"],
        });
      else if (path.includes("/rulesets/"))
        gh.store.set(path, { ...b, id: Number(path.split("/").at(-1)) });
      else gh.store.set(path, { ...(gh.store.get(path) as Table | undefined), ...b });
      return request.method === "PUT" && !path.includes("/rulesets/")
        ? new HttpResponse(null, { status: 204 })
        : json(gh.store.get(path));
    }),
  );
  return gh;
};
