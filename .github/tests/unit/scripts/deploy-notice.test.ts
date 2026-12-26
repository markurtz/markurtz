// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The one issue that says content is waiting on a release: opened, rewritten and closed.
import { describe, expect, test } from "vitest";
import { notice } from "../../../scripts/deploy-notice.mjs";
import { TALK } from "../../helpers/deploy";

/** A fake github-script API with the open issues given, and what it was asked to do. */
const issues = (open: { number: number; title: string; pull_request?: object }[]) => {
  const did: string[] = [];
  const asked: Record<string, unknown>[] = [];
  const api = {
    github: {
      paginate: async (_: unknown, args: Record<string, unknown>) => {
        asked.push(args);
        return open;
      },
      rest: {
        issues: {
          listForRepo: () => undefined,
          create: async (a: { title: string; body: string }) =>
            void did.push(`create ${a.title}\n${a.body}`),
          update: async (a: {
            issue_number: number;
            body?: string;
            state?: string;
            state_reason?: string;
          }) =>
            void did.push(
              `update #${a.issue_number} ${a.state ? `${a.state} as ${a.state_reason}` : a.body}`,
            ),
          createComment: async (a: { issue_number: number; body: string }) =>
            void did.push(`comment #${a.issue_number} ${a.body}`),
        },
      },
    },
    context: { repo: { owner: "o", repo: "r" }, serverUrl: "https://github.com", runId: 7 },
  };
  return { api, did, asked };
};

const WAITING_TITLE = "Content waiting on a release";

describe("the waiting notice", { tags: ["sanity"] }, () => {
  const held = {
    reason: "held" as const,
    tag: "v1.0.0",
    commit: "abcdef1234",
    marks: [`${TALK}:1: ⟦x⟧`],
    files: [TALK],
  };
  test("content that waits opens the issue, then rewrites it", async () => {
    const first = issues([
      { number: 4, title: "Other" },
      { number: 5, title: WAITING_TITLE, pull_request: {} },
    ]);
    expect(await notice(first.api, { waiting: held, deployed: false })).toBe("opened");
    expect(first.did[0]).toContain(`create ${WAITING_TITLE}\nThe content on \`main\` at abcdef1`);
    const again = issues([{ number: 6, title: WAITING_TITLE }]);
    expect(await notice(again.api, { waiting: held, deployed: false })).toBe("updated");
    expect(again.did[0]).toMatch(/^update #6 The content on/);
  });

  test("a deploy that put content live closes it; anything else leaves it", async () => {
    const live = issues([{ number: 6, title: WAITING_TITLE }]);
    expect(await notice(live.api, { deployed: true })).toBe("closed");
    expect(live.did).toEqual([
      "comment #6 The content is live: [this deploy](https://github.com/o/r/actions/runs/7) put it on markurtz.com.",
      "update #6 closed as completed",
    ]);
    // Only open issues are read, and each of them: the notice is found by its title.
    expect(live.asked).toEqual([expect.objectContaining({ owner: "o", repo: "r", state: "open" })]);
    expect(
      await notice(issues([{ number: 6, title: WAITING_TITLE }]).api, { deployed: false }),
    ).toBe("none");
    expect(await notice(issues([]).api, { deployed: true })).toBe("none");
  });

  test("the body names the marks or the release, and the files", async () => {
    const marks = issues([]);
    await notice(marks.api, { waiting: held, deployed: false });
    expect(marks.did[0]).toContain(`- \`${TALK}:1: ⟦x⟧\``);
    const build = issues([]);
    await notice(build.api, {
      waiting: { reason: "build", tag: "v1.0.0", commit: "abc", files: [] },
      deployed: false,
    });
    expect(build.did[0]).toContain("It doesn't build with v1.0.0's code");
    expect(build.did[0]).toContain("[The deploy's run](https://github.com/o/r/actions/runs/7)");
    expect(build.did[0]).toContain("- (no files differ from what is live)");
  });
});
