// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Videos, film previews and copy buttons. YouTube loads (from the no-cookie domain)
 * only when someone presses play.
 *
 * @module
 */

import { $, $$, closest, copyText, esc, ownClick, reducedMotion } from "./dom";

/** Swaps a video link for the YouTube player, and moves focus into it so the keyboard follows. */
const playVideo = (button: HTMLElement): void => {
  // VideoButton writes both data-yt and data-title.
  const id = button.dataset["yt"] as string;
  const box = document.createElement("div");
  box.className = "player";
  box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1" title="${esc(button.dataset["title"] as string)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
  button.replaceWith(box);
  ($("iframe", box) as HTMLIFrameElement).focus();
};

/** Wires videos and copy buttons for the whole document, and this page's film previews. */
export const initMedia = (): void => {
  document.addEventListener("click", (e) => {
    // A talk card's title plays the card's own video, as its picture does.
    const video =
      closest(e, "[data-yt]") ??
      closest(e, "[data-plays]")?.closest("article")?.querySelector<HTMLElement>("[data-yt]");
    // A video is a link to YouTube: a click that asks for a new tab opens it there.
    if (video && !ownClick(e)) {
      e.preventDefault();
      playVideo(video);
    }
    const copy = closest(e, "[data-copy]");
    if (copy) void copyText(copy, copy.dataset["copy"] as string);
  });
  initHoverplay();
};

/**
 * Film previews on cards load on first hover and play muted while the pointer is over. A page a
 * tab band brings in needs its own cards wired, so this runs again there; a card wired already is
 * left alone.
 */
export const initHoverplay = (): void => {
  for (const lead of $$("[data-hoverplay]")) {
    const video = $<HTMLVideoElement>("video", lead);
    if (!video || lead.dataset["wired"] !== undefined) continue;
    lead.dataset["wired"] = "";
    const card = lead.closest<HTMLElement>(".gc") ?? lead;
    card.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "touch" || reducedMotion()) return;
      if (!video.getAttribute("src") && video.dataset["src"]) video.src = video.dataset["src"];
      lead.classList.add("is-playing");
      // A film that can't play shows its still again, not the look of one playing.
      video.play().catch(() => lead.classList.remove("is-playing"));
    });
    card.addEventListener("pointerleave", () => {
      lead.classList.remove("is-playing");
      video.pause();
    });
  }
};
