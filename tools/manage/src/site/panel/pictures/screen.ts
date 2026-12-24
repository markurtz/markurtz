// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A screen of the picture workspace's own (Folders, Save originals, Send): its heading takes the
 * focus as it opens, and Escape inside it steps back before it reaches the panel.
 *
 * @module
 */

import { type RefObject, useEffect, useRef } from "react";

/**
 * A screen of the row: its heading takes the focus as it opens, and Escape inside it steps back
 * to the views, never reaching the panel (which would leave Pictures).
 */
export const useScreen = (onBack: () => void): RefObject<HTMLHeadingElement | null> => {
  const heading = useRef<HTMLHeadingElement>(null);
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });
  useEffect(() => {
    const h = heading.current;
    h?.focus({ preventScroll: false });
    const section = h?.closest("section");
    const escape = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      back.current();
    };
    section?.addEventListener("keydown", escape);
    return () => section?.removeEventListener("keydown", escape);
  }, []);
  return heading;
};

