// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What the production deploy's tests share: the command line run as the workflows run it, a real
// repository with a release and newer content on main, and fakes of GitHub's deployments.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { main } from "../../scripts/deploy.mjs";
import { withEnv } from "@markurtz/testing/env";
import { commitAll, gitIn, tempDir, tempRepo, writeIn } from "@markurtz/testing/fs";

/** What the command line takes beside its arguments: a test's fakes. */
export type Options = NonNullable<Parameters<typeof main>[1]>;
/** How the script runs a command. */
export type Run = NonNullable<Options["run"]>;
/** A deploy: what production's deploy history notes as live, and the run's switches. */
export interface Deploy extends Options {
  readonly live?: string | undefined;
  readonly contentOnly?: boolean;
  readonly paused?: boolean;
}

/** Runs a command for real, as the script does by default. */
export const sh: Run = (cmd, args, { cwd, capture = false }) =>
  capture
    ? execFileSync(cmd, args, { cwd, encoding: "utf8" })
    : (execFileSync(cmd, args, { cwd, stdio: "ignore" }), "");

/** A step's outputs, as the script wrote them to the run's output file. */
const outputsOf = (file: string): Record<string, string> =>
  existsSync(file)
    ? Object.fromEntries(
        readFileSync(file, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
      )
    : {};

/** Production's deploy history, whose newest note is `live`'s content, or which has none. */
export const noted = (live?: string) => async (): Promise<string[]> => (live ? [live] : []);

/** Runs a command with a fresh output file, and gives its exit code and outputs. */
export const command = async (
  argv: string[],
  options: Options,
): Promise<{ code: number; out: Record<string, string> }> => {
  const file = join(tempDir(), "output.txt");
  withEnv({ GITHUB_OUTPUT: file });
  const code = await main(argv, options);
  return { code, out: outputsOf(file) };
};

/**
 * Runs `root`, as workers.yml does, and gives what it wrote for the next steps: whether the site
 * deploys, whether with the run's own content, the content's commit, why content waits, and the
 * changed pages.
 */
export const buildRoot = async ({
  live,
  contentOnly = false,
  paused = false,
  ...options
}: Deploy) => {
  withEnv({ CONTENT_ONLY: String(contentOnly), CONTENT_DEPLOYS: paused ? "off" : "on" });
  const { code, out } = await command(["root"], { ...options, deploys: noted(live) });
  if (code !== 0) throw new Error(`root exited ${code}`);
  return {
    site: out["site"] === "true",
    fresh: out["fresh"] === "true",
    ...(out["content"] && { content: out["content"] }),
    ...(out["waiting"] && { waiting: JSON.parse(out["waiting"]) as Record<string, unknown> }),
    pages: JSON.parse(out["pages"] ?? "[]") as { path: string; title: string }[],
  };
};

/** Runs `try`, as pr.yml does, and gives its answer. */
export const tryContent = async (options: Options) => {
  const { out } = await command(["try"], options);
  return { live: out["live"] === "true", why: out["why"] };
};

export const TALK = "apps/web/src/content/talks/genai.yaml";
export const PHOTO = "apps/web/src/content/media.yaml";

/**
 * A real repository: a release v1.0.0 whose code is `code: 1` and whose content is the talk's
 * first version, then main with the talk's second version. Its origin/main is main. Running mise
 * "builds" the site in apps/web/dist/: a page for the talk, titled after it, and the home page.
 * A build fails when the content holds `needs: new code`.
 */
export const site = () => {
  const cwd = tempRepo({
    "apps/web/package.json": "{}",
    "apps/web/src/lib/code.ts": "export const code = 1;\n",
    [TALK]: "title: First\n",
    [PHOTO]: "jpeg",
  });
  const release = commitAll(cwd, "feat: first");
  gitIn(cwd, "tag", "v1.0.0");
  writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 2;\n");
  writeIn(cwd, TALK, "title: Second\n");
  const head = commitAll(cwd, "content: the second title");
  gitIn(cwd, "update-ref", "refs/remotes/origin/main", head);
  const built: string[] = [];
  const run: Run = (cmd, args, opts) => {
    if (cmd !== "mise") return sh(cmd, args, { ...opts, capture: opts.capture ?? false });
    if (args[1] !== "build") return "";
    const talk = readFileSync(join(opts.cwd, TALK), "utf8");
    if (talk.includes("needs: new code")) throw new Error("the build failed");
    const title = /title: (.*)/.exec(talk)?.[1] ?? "";
    built.push(
      `${readFileSync(join(opts.cwd, "apps/web/src/lib/code.ts"), "utf8").trim()} ${title}`,
    );
    writeIn(opts.cwd, "apps/web/dist/index.html", "<title>Home</title>");
    writeIn(opts.cwd, "apps/web/dist/speaking/genai/index.html", `<title>${title}</title>`);
    return "";
  };
  return { cwd, tmp: tempDir(), run, built, release, head };
};

export const API = "https://api.github.com/repos/o/r/deployments";
export const sha = (c: string) => c.repeat(40);
/** The request for production's deploys, newest first. */
export const LIST = `GET ${API}?environment=cloudflare-production&per_page=100`;

/** A fake GitHub answering each URL (and method) given, and what it was asked. */
export const fakeGithub = (answers: Record<string, unknown>) => {
  const asked: string[] = [];
  const get = (async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${url}`;
    asked.push(`${key} ${(init.headers as Record<string, string>)["authorization"]}`);
    if (!(key in answers)) return new Response(null, { status: 404 });
    return Response.json(answers[key]);
  }) as typeof fetch;
  return { get, asked };
};

/** A fake fetch answering each URL with the statuses given, in turn (the last one repeats). */
export const fakeFetch = (answers: Record<string, number[]>) => {
  const asked: string[] = [];
  const get = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const key = `${init?.method ?? "GET"} ${String(url)}`;
    const sent = (init?.headers as Record<string, string> | undefined)?.["authorization"];
    asked.push(sent ? `${key} as ${sent}` : key);
    const list = answers[key] ?? [];
    if (!list.length) throw new Error("offline");
    const status = list.length > 1 ? (list.shift() as number) : (list[0] as number);
    return new Response(null, { status });
  };
  return { get: get as typeof fetch, asked };
};
export const ORIGIN = "https://dev.markurtz.com";
/** Where the site has the client page. */
export const CLIENT_PAGE = "/studio/clients/";
