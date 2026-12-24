// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Sharing and downloading what is showing or selected: the share sheet, which makes a link and
 * copies it, and downloads, as Share or Screen JPEGs (or a selection's print files): the
 * ready-made zip of that kind for a whole gallery, or one photo at a time.
 *
 * @module
 */

import {
  downloadName,
  downloadsOf,
  type Download,
  type Photo,
  type Zip,
} from "@markurtz/media-contract/gallery";
import { openSetDownloads, startDownload } from "./download";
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

/**
 * Starts one download per photo, a little apart, so the browser asks once and keeps up: each
 * photo's download `d` (its full-size JPEG where it has no such file), and each film as it is.
 */
export const downloadEach = (
  p: Portal,
  s: Session,
  ids: readonly string[],
  d: Download = "screen",
): void => {
  p.toast(ids.length === 1 ? p.t("startDownload") : p.t("startDownloads", { n: ids.length }));
  for (const [i, id] of ids.entries())
    setTimeout(() => {
      const photo = s.gallery.photos.find((x) => x.id === id);
      if (!photo) return;
      if (photo.film) {
        startDownload(photoUrl(s, id, "original"), photo.file);
        return;
      }
      const as = downloadsOf(photo).includes(d) ? d : "screen";
      startDownload(photoUrl(s, id, as), downloadName(photo, as));
    }, i * DOWNLOAD_GAP_MS);
};

/** The photos of some ids, in their order. */
const photosOf = (s: Session, ids: readonly string[]): Photo[] =>
  ids.flatMap((id) => s.gallery.photos.filter((x) => x.id === id));

/** Answers a selection's download: the menu asks Share, Screen or (when all have one) Print. */
export const downloadSelected = (
  p: Portal,
  s: Session,
  button: HTMLElement,
  ids: readonly string[],
): void =>
  openSetDownloads(p, button, photosOf(s, ids), { print: true }, (d) => downloadEach(p, s, ids, d));

/**
 * Downloads what is showing, as Share or Screen, picked from the menu beside the button: the zip
 * of that kind for a whole gallery with nothing filtered out, or photo by photo. The zip is asked
 * about first: opening an address that has none would leave the gallery.
 */
export const downloadShown = (p: Portal, s: Session, button: HTMLElement): void => {
  const ids = shown(p).map((x) => x.id);
  openSetDownloads(p, button, photosOf(s, ids), { print: false }, (d) => {
    void zipOrEach(p, s, ids, d as Zip);
  });
};

/** Downloads a whole gallery's zip of one kind where it has one, else photo by photo. */
const zipOrEach = async (p: Portal, s: Session, ids: readonly string[], z: Zip): Promise<void> => {
  if (s.link.whole && !anyOn(p)) {
    const res = await ask(`${s.base}zip/${z}`, { method: "HEAD" });
    if (res?.ok) {
      location.assign(`${s.base}zip/${z}`);
      return;
    }
    if (res?.status !== NO_ZIP) {
      p.toast(failure(p, res));
      return;
    }
  }
  downloadEach(p, s, ids, z);
};
