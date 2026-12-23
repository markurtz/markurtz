// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A card-only entry's screen, from its row on a list page: its title as the screen's heading, then
 * its facts, read and written by its own address.
 *
 * @module
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readPage } from "../api.ts";
import { EntryFacts } from "../fields/EntryFacts.tsx";
import type { Typing } from "../state.ts";
import { STRUCTURE } from "./words.ts";

export const EntryScreen = ({
  folder,
  typing,
  onTyping,
}: {
  readonly folder: string;
  readonly typing: Typing | undefined;
  readonly onTyping: (typing: Typing | undefined) => void;
}) => {
  const address = `/${folder}/`;
  const [title, setTitle] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let live = true;
    void readPage(address)
      .then((p) => live && setTitle(p.file ? p.title : folder))
      .catch(() => live && setTitle(folder));
    return () => {
      live = false;
    };
  }, [address, folder]);
  // The screen's heading takes the focus as it is drawn, as every screen's does.
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <h2 className="screen-title" tabIndex={-1} ref={heading}>
        {title ?? STRUCTURE.entryFacts}
      </h2>
      <EntryFacts address={address} typing={typing} onTyping={onTyping} />
    </>
  );
};
