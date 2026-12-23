// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The facts of an entry that is a card with no page of its own (a project of Software's, a paper,
 * a talk, a role): its own page.yaml, read and written by its address, from the list page that
 * shows it. Writes go one after another, each over the version the last one left, and say how they
 * went under the form.
 *
 * @module
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { kindNamed } from "@markurtz/content/kinds";
import { readSite, type Site } from "@markurtz/content/site";
import {
  type Edit,
  type NoPage,
  type PageLink,
  type PageView,
  readPage,
  readNames,
  readPages,
  readSettings,
  stagePicture,
  writePage,
} from "../api.ts";
import type { Typing } from "../state.ts";
import { WORDS } from "../words.ts";
import { FactsForm } from "./Facts.tsx";
import { NamesContext, PagesContext, StageContext } from "./Field.tsx";
import { specsOf } from "./spec.ts";
import { TypingContext } from "./typed.tsx";
import { FIELD_WORDS } from "./words.ts";

/** How the entry's last write went. */
type Saved = "idle" | "saving" | "saved" | "clash" | { readonly failed: string };

const sayOf = (s: Saved): string =>
  s === "saving"
    ? WORDS.saving
    : s === "saved"
      ? WORDS.saved
      : s === "clash"
        ? WORDS.clash
        : s === "idle"
          ? ""
          : `${WORDS.failed}: ${s.failed}`;

export const EntryFacts = ({
  address,
  typing,
  onTyping,
}: {
  /** The entry's folder's address, such as /professional/speaking/genai-at-scale. */
  readonly address: string;
  readonly typing?: Typing | undefined;
  readonly onTyping?: (typing: Typing | undefined) => void;
}) => {
  const [page, setPage] = useState<PageView | NoPage>();
  const [site, setSite] = useState<Site>();
  const [pages, setPages] = useState<readonly PageLink[]>();
  const [names, setNames] = useState<ReadonlyMap<string, ReadonlyMap<string, string>>>();
  const [saved, setSaved] = useState<Saved>("idle");
  const latest = useRef<PageView | NoPage>(undefined);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [p, s, all, known] = await Promise.all([
          readPage(address),
          readSettings(),
          readPages(),
          readNames(),
        ]);
        if (!live) return;
        latest.current = p;
        setPage(p);
        setSite(readSite(s.raw));
        setPages(all);
        setNames(known);
      } catch (e) {
        if (live) setSaved({ failed: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      live = false;
    };
  }, [address]);

  const queue = useRef<Promise<void>>(Promise.resolve());
  const save = useCallback(
    (edits: readonly Edit[]): void => {
      queue.current = queue.current.then(async (): Promise<void> => {
        const now = latest.current;
        if (now?.file === undefined) return undefined;
        setSaved("saving");
        const wrote = await writePage(address, now.stamp, edits);
        if (wrote.ok || wrote.clash) {
          latest.current = wrote.page;
          setPage(wrote.page);
        }
        setSaved(wrote.ok ? "saved" : wrote.clash ? "clash" : { failed: wrote.message });
        return undefined;
      });
    },
    [address],
  );

  const typingState = useMemo(
    () => ({ typing, onTyping: onTyping ?? (() => undefined) }),
    [typing, onTyping],
  );
  const stager = useMemo(
    () => ({ address: address, stage: (file: File) => stagePicture(address, file) }),
    [address],
  );
  if (!page || !site)
    return (
      <p className="quiet">{typeof saved === "object" ? sayOf(saved) : FIELD_WORDS.loading}</p>
    );
  if (page.file === undefined || !page.kind) return <p className="quiet">{FIELD_WORDS.noFields}</p>;
  const fields = specsOf(kindNamed(page.kind), site);
  return (
    <TypingContext.Provider value={typingState}>
      <PagesContext.Provider value={pages}>
        <NamesContext.Provider value={names}>
          <StageContext.Provider value={stager}>
            <FactsForm
              fields={fields}
              site={site}
              kind={page.kind}
              doc={page.doc}
              files={page.files}
              save={save}
            />
          </StageContext.Provider>
        </NamesContext.Provider>
        <output className="status" data-status={typeof saved === "object" ? "failed" : saved}>
          {sayOf(saved)}
        </output>
      </PagesContext.Provider>
    </TypingContext.Provider>
  );
};
