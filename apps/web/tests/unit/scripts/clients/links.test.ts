// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// "Links you've made": each share with a few of its photos, Copy link, and a Delete that asks once.
import { describe, expect, onTestFinished, test, vi } from "vitest";
import {
  BASE,
  fakeWorker,
  flush,
  openPortal,
  pressCopyLink,
  q,
  toast,
  visible,
} from "../../../helpers/portal";
import { countLinks } from "../../../../src/scripts/clients/links";
import type { Portal } from "../../../../src/scripts/clients/page";
import type { Session } from "../../../../src/scripts/clients/session";

/** The portal with shares already made: one photo, then the whole gallery. */
const withShares = async () => {
  const worker = fakeWorker();
  const page = await openPortal(worker);
  q('[data-photo-share][data-photo="p4"]').click();
  await pressCopyLink();
  q("[data-share-view]").click();
  await pressCopyLink();
  q("[data-open-links]").click();
  await flush();
  return { worker, ...page };
};

const press = async (): Promise<void> => {
  q("[data-delete-link]").click();
  await flush();
};

describe("links you've made", { tags: ["sanity"] }, () => {
  test("lists each share, and the way back keeps the gallery and its selection", async () => {
    await withShares();
    expect(q("[data-view='links']").hidden).toBe(false);
    expect(q("[data-back]").textContent).toBe("Back to Alex and Sam");
    const rows = [...document.querySelectorAll("[data-link-id]")];
    expect(rows.map((r) => r.querySelector("strong")?.textContent)).toEqual([
      "The whole gallery",
      "1 photo",
    ]);
    expect(rows.map((r) => r.querySelectorAll("img").length)).toEqual([3, 1]);
    q("[data-to-gallery]").click();
    q('[data-photo="p1"] .pick').click();
    q("[data-open-links]").click();
    expect(q("[data-dock='pick']").hidden).toBe(true);
    q("[data-to-gallery]").click();
    expect(q("[data-dock='pick']").hidden).toBe(false);
    expect(visible()).toHaveLength(4);
  });

  test("Delete asks once, then deletes for good", async () => {
    const { worker } = await withShares();
    for (const left of [1, 0]) {
      const button = q("[data-delete-link]");
      button.click();
      expect(button.textContent).toBe("Delete for good?");
      expect(worker.shares).toHaveLength(left + 1);
      button.click();
      // oxlint-disable-next-line no-await-in-loop -- one delete after the other
      await flush();
      expect(worker.shares).toHaveLength(left);
      expect(document.querySelectorAll("[data-link-id]")).toHaveLength(left);
    }
    expect(q("[data-no-links]").hidden).toBe(false);
    expect(q("[data-open-links]").textContent).toBe("Links you've made · 0");
  });

  test("Delete's question goes when the button loses the keyboard, and after a few seconds", async () => {
    const { worker } = await withShares();
    const button = q("[data-delete-link]");
    const label = button.textContent;
    button.focus();
    button.click();
    expect(button.textContent).toBe("Delete for good?");
    button.blur();
    expect(button.textContent).toBe(label);
    expect(button).toHaveClass("btn--quiet");
    expect(button).not.toHaveClass("btn--danger");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // A failed check before the timers are put back must not leave them faked for the next test.
    onTestFinished(() => void vi.useRealTimers());
    button.click();
    expect(button.textContent).toBe("Delete for good?");
    vi.advanceTimersByTime(5000);
    vi.useRealTimers();
    expect(button.textContent).toBe(label);
    // The next press asks again; it deletes nothing.
    button.click();
    await flush();
    expect(button.textContent).toBe("Delete for good?");
    expect(worker.shares).toHaveLength(2);
  });

  test("a second press while the delete is on its way sends no second delete", async () => {
    const { worker } = await withShares();
    const button = q("[data-delete-link]");
    button.click();
    worker.seen.length = 0;
    button.click();
    button.click();
    button.click();
    await flush();
    expect(worker.seen.filter((line) => line.startsWith("DELETE"))).toHaveLength(1);
    expect(worker.shares).toHaveLength(1);
  });

  test("a delete that failed can be pressed again", async () => {
    const { worker } = await withShares();
    const answer = worker.fetch.getMockImplementation();
    const button = q("[data-delete-link]");
    button.click();
    worker.fail(500);
    button.click();
    await flush();
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    if (answer) worker.fetch.mockImplementation(answer);
    button.click();
    await flush();
    expect(worker.shares).toHaveLength(1);
  });

  test("a delete that fails after its question's time goes back to Delete", async () => {
    const { worker } = await withShares();
    const button = q("[data-delete-link]");
    const label = button.textContent;
    button.focus();
    button.click();
    worker.fail(500);
    button.click();
    // The keyboard leaves while the delete is on its way.
    button.blur();
    expect(button.textContent).toBe("Delete for good?");
    await flush();
    expect(button.textContent).toBe(label);
    expect(button).toHaveClass("btn--quiet");
    expect(button).not.toHaveClass("btn--danger");
    expect(worker.shares).toHaveLength(2);
  });

  test("a count that answers after another gallery was opened is dropped", async () => {
    document.body.innerHTML = `<div id="root"><button data-open-links>Links</button></div>`;
    const session = { base: BASE, link: { kind: "client" } } as unknown as Session;
    const portal = {
      root: q("#root"),
      state: { session },
      t: (_key: string, vars: { n: number }) => `Links · ${vars.n}`,
    } as unknown as Portal;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({
          shares: [
            { id: "a", made: "2026-06-01" },
            { id: "b", made: "2026-06-02" },
          ],
        }),
      ),
    );
    onTestFinished(() => void vi.unstubAllGlobals());
    const counting = countLinks(portal, session);
    portal.state.session = { ...session };
    await counting;
    expect(q("[data-open-links]").textContent).toBe("Links");
    await countLinks(portal, portal.state.session as Session);
    expect(q("[data-open-links]").textContent).toBe("Links · 2");
  });

  test("a list that answers after Back was pressed draws nothing over the gallery", async () => {
    const worker = fakeWorker();
    await openPortal(worker);
    q('[data-photo-share][data-photo="p4"]').click();
    await pressCopyLink();
    q("[data-open-links]").click();
    q("[data-to-gallery]").click();
    await flush();
    expect(q("[data-view='gallery']").hidden).toBe(false);
    expect(document.querySelectorAll("[data-link-id]")).toHaveLength(0);
  });

  test("Back to the gallery returns to where it was scrolled, not to the top", async () => {
    await openPortal(fakeWorker());
    vi.stubGlobal("scrollY", 1234);
    q("[data-open-links]").click();
    await flush();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    q("[data-to-gallery]").click();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 1234);
  });

  test("shows a share made or deleted here before the Worker's lagging list does", async () => {
    const worker = fakeWorker({ lag: true });
    await openPortal(worker);
    q('[data-photo-share][data-photo="p4"]').click();
    await pressCopyLink();
    await flush();
    expect(q("[data-open-links]").textContent).toBe("Links you've made · 1");
    q("[data-open-links]").click();
    await flush();
    expect(document.querySelectorAll("[data-link-id]")).toHaveLength(1);
    // The list catches up: the share is shown once, not twice.
    worker.catchUp();
    q("[data-to-gallery]").click();
    q("[data-open-links]").click();
    await flush();
    expect(document.querySelectorAll("[data-link-id]")).toHaveLength(1);
    // Deleted here, it stays gone while the list still holds it, and after.
    await press();
    await press();
    q("[data-to-gallery]").click();
    q("[data-open-links]").click();
    await flush();
    expect(document.querySelectorAll("[data-link-id]")).toHaveLength(0);
    expect(q("[data-open-links]").textContent).toBe("Links you've made · 0");
    worker.catchUp();
    q("[data-to-gallery]").click();
    q("[data-open-links]").click();
    await flush();
    expect(document.querySelectorAll("[data-link-id]")).toHaveLength(0);
  });

  test("Copy link copies that share's address, or shows it when it can't", async () => {
    const { writeText } = await withShares();
    q("[data-copy-link]").click();
    await flush();
    expect(writeText).toHaveBeenLastCalledWith("https://markurtz.com/s/share1");
    expect(toast()).toBe("Link copied.");
    writeText.mockRejectedValue(new Error("denied"));
    q("[data-copy-link]").click();
    await flush();
    expect(toast()).toContain("https://markurtz.com/s/share1");
  });

  test("a delete with no answer says so, and one a dead link asks for says to reload", async () => {
    const { worker } = await withShares();
    worker.drop();
    await press();
    await press();
    expect(toast()).toBe("Something went wrong. Try again in a moment.");
    worker.fail(403);
    await press();
    expect(toast()).toBe("This link isn't answering any more. Reload the page to open it again.");
  });

  test("the keyboard moves to the list, stays on it after a delete, and goes back", async () => {
    await withShares();
    const heading = q("[data-view='links'] h2");
    q("[data-to-gallery]").click();
    const button = q("[data-open-links]");
    expect(document.activeElement).toBe(button);
    button.click();
    await flush();
    expect(document.activeElement).toBe(heading);
    q("[data-delete-link]").focus();
    await press();
    await press();
    expect(document.activeElement).toBe(heading);
  });

  test("a delete or a list that fails says so, and a limit says when to try again", async () => {
    const { worker } = await withShares();
    worker.fail(500);
    await press();
    await press();
    expect(toast()).toBe("Something went wrong. Try again in a moment.");
    worker.fail(429, 60);
    await press();
    expect(toast()).toBe("That's a lot at once. Try again in a minute.");
    expect(document.querySelectorAll("[data-link-id]")).toHaveLength(2);
    worker.fail(500);
    q("[data-open-links]").click();
    await flush();
    expect(toast()).toBe("Something went wrong. Try again in a moment.");
    worker.fail(429, 60);
    q("[data-open-links]").click();
    await flush();
    expect(toast()).toBe("That's a lot at once. Try again in a minute.");
    worker.garble();
    q("[data-open-links]").click();
    await flush();
    expect(toast()).toBe("Something went wrong. Try again in a moment.");
  });

  test("a share made before any list came back counts by asking for the list", async () => {
    const worker = fakeWorker();
    const answer = worker.fetch.getMockImplementation();
    let firstList = true;
    worker.fetch.mockImplementation(async (url, init) => {
      if (url === `${BASE}shares` && init?.method === undefined && firstList) {
        firstList = false;
        return new Response("busy", { status: 503 });
      }
      return (answer as NonNullable<typeof answer>)(url, init);
    });
    await openPortal(worker);
    q("[data-share-view]").click();
    await pressCopyLink();
    await flush();
    expect(q("[data-open-links]").textContent).toBe("Links you've made · 1");
  });

  test("a delete recounts from the list it has, without asking for the list again", async () => {
    const { worker } = await withShares();
    const lists = () => worker.seen.filter((r) => r === `GET ${BASE}shares`).length;
    const before = lists();
    await press();
    await press();
    expect(lists()).toBe(before);
    expect(q("[data-open-links]").textContent).toBe("Links you've made · 1");
  });
});
