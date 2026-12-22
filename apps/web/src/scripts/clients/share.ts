// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Sharing and downloading what is showing or selected: the share sheet, which makes a link and
 * copies it, and downloads, as the ready-made zip for a whole gallery or one photo at a time.
 *
 * @module
 */

import { downloadName } from "@markurtz/media-contract/gallery";
import { startDownload } from "./download";
import { anyOn, shown } from "./filter";
import { failure, noteMade, recountLinks, type MadeLink } from "./links";
import { LONG_TOAST_MS, type Portal } from "./page";
import { ask, photoUrl, type Session } from "./session";

/** The gap between downloads started one per photo, in ms, so the browser keeps up. */
const DOWNLOAD_GAP_MS = 400;

/** The share sheet. */
export interface Sheet {
  /** Opens it over these photos, or the whole gallery with null. */
  open(photos: readonly string[] | null): void;
}

/** The answer when a whole gallery has no zip: too big for one, or a new one is on its way. */
const NO_ZIP = 404;

/**
 * Copies text that is still on its way. Safari copies only while a press is being answered, so
 * the clipboard is given the promise at once; a browser without that gets the text when it comes.
 */
const copyLater = async (text: Promise<string>): Promise<void> => {
  if (typeof ClipboardItem === "undefined") await navigator.clipboard.writeText(await text);
  else
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })),
      }),
    ]);
};

/** Makes a share of some photos and copies its link. */
const makeShare = async (
  p: Portal,
  s: Session,
  photos: readonly string[] | null,
  download: boolean,
): Promise<void> => {
  let res: Response | undefined;
  const asked = (async () => {
    res = await ask(`${s.base}shares`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ photos, download }),
    });
    if (!res?.ok) throw new Error("no share was made");
    const made = (await res.json()) as MadeLink;
    noteMade(s, made);
    return { url: new URL(made.url, location.origin).href, download: made.download };
  })();
  const copying = copyLater(asked.then((made) => made.url)).then(
    () => true,
    () => false,
  );
  let made: Awaited<typeof asked>;
  try {
    made = await asked;
  } catch {
    p.toast(failure(p, res));
    return;
  }
  if (await copying) p.toast(made.download ? p.t("copiedDownload") : p.t("copiedView"));
  else p.toast(p.t("copyFailed", { url: made.url }), LONG_TOAST_MS);
  recountLinks(p, s);
};

/** Wires the share sheet, on a page that has one. */
export const makeSheet = (p: Portal): Sheet => {
  const sheet = p.el<HTMLDialogElement>("[data-sheet]");
  let sharing: readonly string[] | null = null;
  sheet.addEventListener("close", () => {
    const { session } = p.state;
    if (sheet.returnValue !== "go" || !session) return;
    const download = p.canDownload() && p.el<HTMLInputElement>("[data-sheet-check]").checked;
    void makeShare(p, session, sharing, download);
  });
  return {
    open(photos) {
      sharing = photos;
      const n = photos?.length;
      const which = n === undefined ? "Gallery" : n === 1 ? "One" : "N";
      const vars = n === undefined ? {} : { n };
      p.el("[data-sheet-title]").textContent = p.t(`share${which}`, vars);
      p.el("[data-sheet-body]").textContent = p.t(`sheet${which}`, vars);
      p.el("[data-sheet-dl]").hidden = !p.canDownload();
      p.el<HTMLInputElement>("[data-sheet-check]").checked = false;
      // A press of Escape leaves the last answer in place, so start from none.
      sheet.returnValue = "";
      sheet.showModal();
    },
  };
};

/** Starts one download per photo, a little apart, so the browser asks once and keeps up. */
export const downloadEach = (p: Portal, s: Session, ids: readonly string[]): void => {
  p.toast(ids.length === 1 ? p.t("startDownload") : p.t("startDownloads", { n: ids.length }));
  for (const [i, id] of ids.entries())
    setTimeout(() => {
      const photo = s.gallery.photos.find((x) => x.id === id);
      if (!photo) return;
      // A photo downloads full size, as the zip has it; a film as it is.
      if (photo.film) startDownload(photoUrl(s, id, "original"), photo.file);
      else startDownload(photoUrl(s, id, "screen"), downloadName(photo, "screen"));
    }, i * DOWNLOAD_GAP_MS);
};

/**
 * Downloads what is showing: the zip for a whole gallery with nothing filtered out, or photo by
 * photo. The zip is asked about first: opening an address that has none would leave the gallery.
 */
export const downloadShown = async (p: Portal, s: Session): Promise<void> => {
  const ids = shown(p).map((x) => x.id);
  if (s.link.whole && !anyOn(p)) {
    const res = await ask(`${s.base}zip`, { method: "HEAD" });
    if (res?.ok) {
      location.assign(`${s.base}zip`);
      return;
    }
    if (res?.status !== NO_ZIP) {
      p.toast(failure(p, res));
      return;
    }
  }
  downloadEach(p, s, ids);
};
