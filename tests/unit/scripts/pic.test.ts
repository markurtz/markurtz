// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Photos over their blurred previews (media N-036): one still loading waits hidden over its
// preview and shows once it loads or fails; one already loaded, and the preview, are left alone.
import { describe, expect, test } from "vitest";
import { WAITING, initPics } from "../../../src/scripts/pic";

/** A photo over its preview; `done` marks the photo as already loaded. */
const pic = (done: boolean): { photo: HTMLImageElement; blur: HTMLImageElement } => {
  document.body.innerHTML =
    '<span class="pic"><img class="pic-blur" alt="" aria-hidden="true"><img alt="A photo"></span>';
  const [blur, photo] = [...document.querySelectorAll("img")] as HTMLImageElement[];
  Object.defineProperty(photo, "complete", { value: done });
  Object.defineProperty(blur, "complete", { value: false });
  return { photo: photo as HTMLImageElement, blur: blur as HTMLImageElement };
};

describe("initPics", { tags: ["sanity"] }, () => {
  test.each(["load", "error"])("a photo waits over its preview until it fires %s", (event) => {
    const { photo, blur } = pic(false);
    initPics();
    expect(photo.classList.contains(WAITING)).toBe(true);
    expect(blur.classList.contains(WAITING)).toBe(false);
    photo.dispatchEvent(new Event(event));
    expect(photo.classList.contains(WAITING)).toBe(false);
  });

  test("a photo already loaded shows at once", () => {
    const { photo } = pic(true);
    initPics();
    expect(photo.classList.contains(WAITING)).toBe(false);
  });
});
