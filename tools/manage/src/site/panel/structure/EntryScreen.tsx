// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A card-only entry's screen, from its row on a list page: its title as the screen's heading, its
 * title and summary (the card's words), then its facts, read and written by its own address.
 *
 * @module
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Edit, type PageView, readPage, writePage } from "../api.ts";
import { Details } from "../Details.tsx";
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
  const [page, setPage] = useState<PageView>();
  const [title, setTitle] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let live = true;
    void readPage(address)
      .then((p) => {
        if (live) setTitle(p.file ? p.title : folder);
        if (live && p.file) setPage(p);
        return undefined;
      })
      .catch(() => live && setTitle(folder));
    return () => {
      live = false;
    };
  }, [address, folder]);
  /**
   * Writes the title or summary. Its facts are written beside it, by the same file: a write that
   * finds the file changed reads it again and goes once more, since a title or summary is a whole
   * value, not a change to one.
   */
  const save = (edits: readonly Edit[]): void => {
    const send = async (stamp: string, again: boolean): Promise<void> => {
      const wrote = await writePage(address, stamp, edits);
      if (wrote.ok) setPage(wrote.page);
      else if (wrote.clash && again && wrote.page.file) await send(wrote.page.stamp, false);
    };
    // The form shows once the page is read.
    void send((page as PageView).stamp, true).catch(() => undefined);
  };
  // The screen's heading takes the focus as it is drawn, as every screen's does.
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <h2 className="screen-title" tabIndex={-1} ref={heading}>
        {title ?? STRUCTURE.entryFacts}
      </h2>
      {page ? (
        <Details
          page={page}
          row={{ id: "details", kind: "details", text: page.title }}
          save={save}
          typing={typing}
          onTyping={onTyping}
        />
      ) : null}
      <EntryFacts address={address} typing={typing} onTyping={onTyping} />
    </>
  );
};
