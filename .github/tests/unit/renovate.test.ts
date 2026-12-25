// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Renovate merges nothing by itself: every update waits for a person and the required checks, so
// the config holds no rule that turns auto-merge on. Its mise manager reads every tool pin file.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

interface Rule {
  matchManagers?: string[];
  matchDepTypes?: string[];
  registryUrls?: string[];
  matchPackageNames?: string[];
  matchUpdateTypes?: string[];
  enabled?: boolean;
  automerge?: boolean;
}

/**
 * JSON5 without its comments: `//` to the end of a line and `/* … *\/`, wherever they sit, but
 * never inside a string, where an address has `//` of its own.
 */
const withoutComments = (text: string): string => {
  let out = "";
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const [here, next] = [text[i] as string, text[i + 1]];
    if (quote) {
      out += here;
      if (here === "\\") out += text[++i] ?? "";
      else if (here === quote) quote = "";
    } else if (here === '"' || here === "'") {
      quote = here;
      out += here;
    } else if (here === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (here === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += here;
  }
  return out;
};

/**
 * A config, read whole: JSON5 without its comments is YAML (unquoted keys and trailing commas
 * included), so no layout or indentation is assumed.
 */
const read = (text: string): unknown => parse(withoutComments(text));

const config = (): {
  mise: { managerFilePatterns: string[] };
  packageRules: Rule[];
  enabledManagers: string[];
  customManagers: { managerFilePatterns: string[]; matchStrings: string[] }[];
  postUpdateOptions?: string[];
} => read(readFileSync(".github/renovate.json5", "utf8")) as ReturnType<typeof config>;

/**
 * Where a config turns auto-merge on: `automerge: true` at any depth (the top level, a package
 * rule, vulnerabilityAlerts, lockFileMaintenance and the like), and a preset in any `extends`
 * that does it, such as `:automergeMinor`. The platform keys only say how a merge would be
 * made once something turns it on, so these are what must stay out.
 */
const automergeIn = (value: unknown, at = ""): string[] => {
  if (Array.isArray(value)) return value.flatMap((item, i) => automergeIn(item, `${at}[${i}]`));
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, inner]) => {
    const path = at ? `${at}.${key}` : key;
    if (key === "automerge" && inner === true) return [path];
    if (key === "extends" && Array.isArray(inner))
      return inner
        .filter((preset) => /automerge/i.test(String(preset)))
        .map((preset) => `${path}: ${String(preset)}`);
    return automergeIn(inner, path);
  });
};

describe("the Renovate config", { tags: ["smoke"] }, () => {
  test("turns auto-merge on nowhere", () => {
    expect(automergeIn(config())).toEqual([]);
  });

  test("auto-merge is found wherever a config could turn it on", () => {
    const on = `{
      // automerge: true in a comment is nothing
      $schema: "https://docs.renovatebot.com/renovate-schema.json", // an address keeps its //
      extends: ["config:recommended", ":automergeMinor"],
      "automerge": true, /* quoted, at the top */
      vulnerabilityAlerts: { automerge: true },
      lockFileMaintenance: { enabled: true, automerge: true },
      packageRules: [
        { matchUpdateTypes: ["patch"], automerge: true }, { extends: [":automergeDigest"] },
        { automerge: false, automergeType: "pr" },
      ],
    }`;
    expect((read(on) as { $schema: string }).$schema).toBe(
      "https://docs.renovatebot.com/renovate-schema.json",
    );
    expect(automergeIn(read(on))).toEqual([
      "extends: :automergeMinor",
      "automerge",
      "vulnerabilityAlerts.automerge",
      "lockFileMaintenance.automerge",
      "packageRules[0].automerge",
      "packageRules[1].extends: :automergeDigest",
    ]);
  });
});

describe("the Renovate mise manager", { tags: ["smoke"] }, () => {
  test("reads every tool pin file in every .mise/conf.d/", () => {
    const patterns = config().mise.managerFilePatterns.map(
      (p) => new RegExp(p.replace(/^\/(.*)\/$/, "$1")),
    );
    // The root's and every project's: each has a .mise/ of its own.
    const pins = execFileSync("git", ["ls-files", ".mise/conf.d/*.toml", "*/.mise/conf.d/*.toml"], {
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean);
    expect(pins.some((file) => file.startsWith(".mise/conf.d/"))).toBe(true);
    expect(pins.filter((file) => !patterns.some((p) => p.test(file)))).toEqual([]);
    expect(patterns.some((p) => p.test("tools/manage/.mise/conf.d/media.toml"))).toBe(true);
    expect(patterns.some((p) => p.test(".mise/config.toml"))).toBe(false);
  });
});

describe("the pins no built-in manager reads", { tags: ["smoke"] }, () => {
  test("the setup action's mise version is found by the custom manager, at every install", () => {
    expect(config().enabledManagers).toContain("custom.regex");
    const [manager] = config().customManagers;
    const file = ".github/actions/setup/action.yml";
    const patterns = (manager?.managerFilePatterns ?? []).map(
      (p) => new RegExp(p.replace(/^\/(.*)\/$/, "$1")),
    );
    expect(patterns.some((p) => p.test(file))).toBe(true);
    const text = readFileSync(file, "utf8");
    const found = (manager?.matchStrings ?? []).flatMap((m) =>
      Array.from(text.matchAll(new RegExp(m, "g"))),
    );
    const installs = text.split("jdx/mise-action@").length - 1;
    expect(installs).toBeGreaterThan(0);
    expect(found.map((m) => m.groups?.["currentValue"])).toHaveLength(installs);
    expect(new Set(found.map((m) => m.groups?.["currentValue"])).size).toBe(1);
  });

  test("the Cloudflare provider's pin is read, and OpenTofu's own version is left to mise", () => {
    expect(config().enabledManagers).toContain("terraform");
    expect(readFileSync("infra/versions.tf", "utf8")).toMatch(/required_providers \{/);
    const rules = config().packageRules.filter((r) => r.matchManagers?.includes("terraform"));
    expect(rules.find((r) => r.enabled === false)?.matchDepTypes).toEqual(["required_version"]);
    // The registry the lock file names is the one asked for updates.
    const [registry] = rules.find((r) => r.registryUrls)?.registryUrls ?? [];
    expect(registry).toBe("https://registry.opentofu.org");
    expect(readFileSync("infra/.terraform.lock.hcl", "utf8")).toContain(
      `provider "${new URL(registry ?? "").host}/cloudflare/cloudflare"`,
    );
  });
});

describe("the lockfile after an update", { tags: ["smoke"] }, () => {
  test("is deduped, so no package keeps an older copy beside the catalog's", () => {
    expect(config().postUpdateOptions).toContain("pnpmDedupe");
  });
});

describe("the Cooklang parser's pin", { tags: ["smoke"] }, () => {
  test("takes patches only: its minors and majors are turned off", () => {
    const rule = config().packageRules.find((r) =>
      r.matchPackageNames?.includes("@cooklang/cooklang"),
    );
    expect(rule?.matchUpdateTypes?.toSorted()).toEqual(["major", "minor"]);
    expect(rule?.enabled).toBe(false);
  });
});
