// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Fast tagging's keys and paint. Keys 1 to 9 put the tag pinned to them on the pictures picked,
 * or take it off when they all carry it; B turns paint on and off. While painting, a click on a
 * picture, or a drag across pictures, puts the paint's tags on them (with ⌥, takes them off) as
 * one collected change for each stroke, instead of picking them; Esc stops painting.
 *
 * @module
 */

import { useEffect } from "react";
import type { Picture } from "../api.ts";
import { useShell } from "../shell/context.ts";
import { typing } from "../shell/keys.ts";
import { useMedia, usePicked } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { leafOf, tagChange, toggleChange } from "./model.ts";
import { useSession } from "./session.ts";
import { useTagged } from "./TagBox.tsx";

/** No pictures, kept the same between renders. */
const NONE: readonly Picture[] = [];

/** Whether a dialog or drawer is open over the window: its keys wait then. */
const covered = (): boolean => document.querySelector("dialog[open]") !== null;

/** The picture a pointer is over, by its tile. */
const tileAt = (target: EventTarget | null): string | undefined =>
  target instanceof Element
    ? (target.closest<HTMLElement>(".tile[data-id]")?.dataset["id"] ?? undefined)
    : undefined;

/** Listens for keys 1 to 9 and B, and paints while paint is on. */
export const useTagKeys = (): void => {
  const [, store] = useStore((s) => s.album);
  const picked = useTagged(usePicked());
  const media = useMedia();
  const all = useTagged(media.data?.pictures ?? NONE);
  const { tell } = useShell();
  const [pinned, session] = useSession((s) => s.pinned);
  const [painting] = useSession((s) => s.painting);
  const [palette] = useSession((s) => s.palette);

  useEffect(() => {
    const keys = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e) || covered()) return;
      if (e.key === "b" || e.key === "B") {
        session.paint(!session.get().painting);
        return;
      }
      const n = /^[1-9]$/.test(e.key) ? Number(e.key) : 0;
      const tag = pinned[n - 1];
      if (!n) return;
      if (!tag) {
        tell({ text: `Key ${n} has no tag: pin one from the tag box.` });
        return;
      }
      if (!picked.length) {
        tell({ text: `Pick pictures for ${leafOf(tag)} first.` });
        return;
      }
      const made = toggleChange(picked, tag);
      if (made) {
        store.addChange(made);
        session.used([tag]);
      }
    };
    globalThis.addEventListener("keydown", keys);
    return () => globalThis.removeEventListener("keydown", keys);
  }, [pinned, picked, store, session, tell]);

  useEffect(() => {
    if (!painting) return undefined;
    let stroke: { ids: Set<string>; off: boolean } | undefined;
    const end = (): void => {
      if (!stroke) return;
      const own = all.filter((p) => stroke?.ids.has(p.id));
      const made = stroke.off ? tagChange(own, [], palette) : tagChange(own, palette);
      stroke = undefined;
      if (made) store.addChange(made);
    };
    const down = (e: PointerEvent): void => {
      const id = tileAt(e.target);
      if (id === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      if (!palette.length) {
        tell({ text: "Pick the tags to paint first." });
        return;
      }
      stroke = { ids: new Set([id]), off: e.altKey };
    };
    const over = (e: PointerEvent): void => {
      const id = tileAt(e.target);
      if (stroke && id !== undefined) stroke.ids.add(id);
    };
    /** A click on a tile while painting paints; it never picks. */
    const click = (e: MouseEvent): void => {
      if (tileAt(e.target) === undefined) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const escape = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || covered()) return;
      e.stopPropagation();
      session.paint(false);
    };
    document.body.dataset["painting"] = "";
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerover", over, true);
    document.addEventListener("pointerup", end, true);
    document.addEventListener("click", click, true);
    globalThis.addEventListener("keydown", escape, true);
    return () => {
      delete document.body.dataset["painting"];
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerover", over, true);
      document.removeEventListener("pointerup", end, true);
      document.removeEventListener("click", click, true);
      globalThis.removeEventListener("keydown", escape, true);
    };
  }, [painting, palette, all, store, session, tell]);
};
