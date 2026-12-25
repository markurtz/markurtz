// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Vitest config every project calls: unit and integration projects over its tests, an e2e
// project when asked, the repo-root setup when asked, and the shared coverage policy.
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readPolicy } from "../../../../.mise/lib/coverage";
import { inDir, REPO } from "../../src/fs";
import { packageConfig } from "../../src/package-config";

type Project = {
  test: { name: string; include: string[]; setupFiles: string[]; globalSetup?: string[] };
};
const projects = (config: ReturnType<typeof packageConfig>): Project[] =>
  (config.test?.projects ?? []) as unknown as Project[];

describe("packageConfig", { tags: ["sanity"] }, () => {
  test("gives a unit and an integration project over tests/, with the shared setup", () => {
    const config = packageConfig();
    const [unit, integration, ...rest] = projects(config);
    expect(rest).toEqual([]);
    expect(unit?.test.include).toEqual(["tests/unit/**/*.test.ts"]);
    expect(integration?.test.include).toEqual(["tests/integration/**/*.test.ts"]);
    expect(integration?.test.globalSetup).toEqual([]);
    expect(unit?.test.setupFiles).toHaveLength(1);
    expect(unit?.test.setupFiles[0]).toMatch(/setup-node\.ts$/);
    expect(config.test?.coverage).toMatchObject({ include: ["src/**/*.ts", ".mise/lib/**/*.ts"] });
  });

  test("takes the coverage bar of the project it runs in, and refuses a folder with none", () => {
    // This package's own tests run in its folder, so the bar is the one named for it.
    expect(packageConfig().test?.coverage).toMatchObject({
      thresholds: readPolicy("packages/testing", join(REPO, ".config/coverage.toml")).thresholds,
    });
    inDir(join(REPO, "packages"));
    expect(() => packageConfig()).toThrow(
      '.config/coverage.toml: no [projects."packages"] section',
    );
  });

  test("adds an e2e project, the repo-root setup, a global setup and another tests folder", () => {
    const config = packageConfig(["./setup.ts"], { e2e: true, repoRoot: true, tests: "." });
    const [unit, integration, e2e] = projects(config);
    expect(unit?.test.setupFiles[1]).toMatch(/repo-root\.ts$/);
    expect(integration?.test.globalSetup).toEqual(["./setup.ts"]);
    expect(e2e?.test.include).toEqual(["./e2e/**/*.test.ts"]);
  });

  test("the e2e project reaches the real network: the live setup, no fake one, long timeouts", () => {
    const [, , e2e] = projects(packageConfig([], { e2e: true, repoRoot: true }));
    expect(e2e?.test.setupFiles).toEqual([
      expect.stringMatching(/setup-live\.ts$/),
      expect.stringMatching(/repo-root\.ts$/),
    ]);
    expect(e2e?.test).toMatchObject({ testTimeout: 300_000, hookTimeout: 300_000 });
  });
});
