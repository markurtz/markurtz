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

import {
  createContext,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { kindNamed } from "@markurtz/content/kinds";
import type { Site } from "@markurtz/content/site";
import { siteWithOrgs } from "./orgs.ts";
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
import { type FactGroup, FactsForm } from "./Facts.tsx";
import { NamesContext, PagesContext, StageContext } from "./Field.tsx";
import { type FieldSpec, specsOf } from "./spec.ts";
import { TypingContext } from "./typed.tsx";
import { FIELD_WORDS } from "./words.ts";

/** Whether an edit sets a value whole, which can be made again over a changed file. */
const isWhole = (edit: Edit): boolean =>
  edit.moveTo === undefined && edit.insert === undefined && edit.count === undefined;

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

/** How what an entry's screen draws around its form writes: after the form's writes before it. */
export const EntrySave = createContext<(edits: readonly Edit[]) => void>(() => undefined);

/** What an entry's screen lays out around its facts, once the entry is read. */
export interface EntryLayout {
  /** What shows before the form: the entry's card as the site draws it. */
  readonly before?: ReactNode;
  /** The groups the form is laid out in, with what each shows around its fields. */
  readonly groups?: readonly FactGroup[];
}

interface EntryFactsProps {
  /** The entry's folder's address, such as /professional/speaking/genai-at-scale. */
  readonly address: string;
  readonly typing?: Typing | undefined;
  readonly onTyping?: (typing: Typing | undefined) => void;
  /**
   * Lays the screen out around the form, given the entry as read and its kind's fields. What it
   * draws writes by {@link EntrySave}, one write after another, as every write of the form goes.
   */
  readonly layout?: (page: PageView, fields: readonly FieldSpec[]) => EntryLayout;
  /** What shows over the form until the entry is read, or when it can't be: its heading. */
  readonly fallback?: ReactNode;
}

/**
 * An entry's facts. Each entry's is a screen of its own: shown for another address, it starts
 * again, so nothing read, held or said for the last entry shows over the next.
 */
export const EntryFacts = (props: EntryFactsProps) => (
  <EntryFactsOf key={props.address} {...props} />
);

const EntryFactsOf = ({ address, typing, onTyping, layout, fallback }: EntryFactsProps) => {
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
        const named = await siteWithOrgs(s.raw);
        if (!live) return;
        latest.current = p;
        setPage(p);
        setSite(named);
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

  // Gone from the screen: a write still on its way finishes, and says nothing here.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const save = useCallback(
    (edits: readonly Edit[]): void => {
      queue.current = queue.current.then(async (): Promise<void> => {
        const now = latest.current;
        if (now?.file === undefined) return undefined;
        if (!gone.current) setSaved("saving");
        let wrote = await writePage(address, now.stamp, edits).catch((e: unknown) => ({
          ok: false as const,
          clash: false as const,
          message: e instanceof Error ? e.message : String(e),
        }));
        // The file changed beside the panel: values set whole (a title, a fact) go once more over
        // it as it is now; a move or an insert, made against what was shown, doesn't.
        if (!wrote.ok && wrote.clash && wrote.page.file !== undefined && edits.every(isWhole))
          wrote = await writePage(address, wrote.page.stamp, edits).catch((e: unknown) => ({
            ok: false as const,
            clash: false as const,
            message: e instanceof Error ? e.message : String(e),
          }));
        // The page as written is kept for the write after it, drawn or not.
        if (wrote.ok || wrote.clash) latest.current = wrote.page;
        if (gone.current) return undefined;
        if (wrote.ok || wrote.clash) setPage(wrote.page);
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
      <>
        {fallback}
        <p className="quiet">{typeof saved === "object" ? sayOf(saved) : FIELD_WORDS.loading}</p>
      </>
    );
  if (page.file === undefined || !page.kind)
    return (
      <>
        {fallback}
        <p className="quiet">{FIELD_WORDS.noFields}</p>
      </>
    );
  const fields = specsOf(kindNamed(page.kind), site);
  const laid = layout?.(page, fields);
  return (
    <EntrySave value={save}>
      <TypingContext.Provider value={typingState}>
        <PagesContext.Provider value={pages}>
          <NamesContext.Provider value={names}>
            <StageContext.Provider value={stager}>
              {laid?.before}
              <FactsForm
                fields={fields}
                site={site}
                kind={page.kind}
                doc={page.doc}
                files={page.files}
                save={save}
                toFill={page.toFill}
                {...(laid?.groups && { groups: laid.groups })}
              />
            </StageContext.Provider>
          </NamesContext.Provider>
          <output className="status" data-status={typeof saved === "object" ? "failed" : saved}>
            {sayOf(saved)}
          </output>
        </PagesContext.Provider>
      </TypingContext.Provider>
    </EntrySave>
  );
};
