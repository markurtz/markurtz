// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery's Page screen: its gallery.yaml's page as rows, edited as a page of the site
 * is (the same rows, grips, Add a section and row screens), each change written into gallery.yaml at
 * once over the version read.
 *
 * A page laid out the old way, or with edits from the old page editor waiting for it, is shown
 * as Convert would leave it, with Convert and where it keeps the files as they were; nothing is
 * written until Convert is pressed. Waiting edits can be discarded instead, behind a confirm.
 *
 * @module
 */

import {
  createElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { allLevels } from "@markurtz/media-contract/tags";
import type { Picture } from "../../app/albums/types.ts";
import type { GalleryLayout, Need } from "../clients/layout.ts";
import type { Edit } from "./api.ts";
import { MANAGE_API, readJson } from "./api.ts";
import { useEscape } from "./kit/parts.tsx";
import { type EditorProps, editorOf, type MakeEdits } from "./registry.ts";
import type { Screen, Typing } from "./state.ts";
import { PageRows } from "./structure/PageRows.tsx";
import { CLIENT_WORDS as W, rowHeading, rowWords, WORDS } from "./words.ts";

/** Where the Page screen stands: the rows, or one row's screen. */
type At =
  | { readonly name: "rows"; readonly from?: string }
  | { readonly name: "row"; readonly row: string };

/** How the last write went. */
type Said =
  | { readonly kind: "saving" }
  | { readonly kind: "written" }
  | { readonly kind: "moved" }
  | { readonly kind: "converted" }
  | { readonly kind: "discarded" }
  | { readonly kind: "failed"; readonly message: string };

/** A write's answer: the page as it is now, or it changed since it was read. */
const write = async (
  path: string,
  body: unknown,
  method: string,
): Promise<{ layout: GalleryLayout; moved: boolean }> => {
  const res = await fetch(`${MANAGE_API}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  // A failure from past the tool (a proxy, a crash) may say nothing in JSON: its status says it.
  const json = (await res.json().catch(() => ({}))) as GalleryLayout & {
    error?: string;
    layout?: GalleryLayout;
  };
  if (res.status === 409 && json.layout) return { layout: json.layout, moved: true };
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return { layout: json, moved: false };
};

/** The words of how the last write went. */
const saidWords = (said: Said): string =>
  said.kind === "failed"
    ? said.message
    : {
        saving: W.saving,
        written: W.written,
        moved: W.layoutMoved,
        converted: W.converted,
        discarded: W.discarded,
      }[said.kind];

/** Convert, and the waiting edits: what converting does, and where it keeps the old files. */
const Converting = ({
  layout,
  busy,
  onConvert,
  onDiscard,
}: {
  readonly layout: GalleryLayout;
  readonly busy: boolean;
  readonly onConvert: () => void;
  readonly onDiscard: () => void;
}) => {
  const [asking, setAsking] = useState(false);
  // The question opens on its safe answer, and Escape gives it, the focus back on the ask.
  const question = useRef<HTMLFieldSetElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const asker = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);
  useEscape(question, () => setAsking(false));
  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (wasAsking.current) asker.current?.focus();
    wasAsking.current = asking;
  }, [asking]);
  const c = layout.converting;
  if (!c) return null;
  return (
    <section className="cl-details" aria-label={W.convertHead}>
      <h3 className="live-head">{W.convertHead}</h3>
      {c.long ? <p>{W.convertLong}</p> : null}
      {c.waiting.length ? (
        <>
          <p>{W.waitingSays(c.waiting.length)}</p>
          <ul className="checks" aria-label={W.waiting}>
            {c.waiting.map((title, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- the same title can come twice
              <li key={i}>{title}</li>
            ))}
          </ul>
        </>
      ) : null}
      {c.skipped.length ? (
        <ul className="checks" aria-label={W.skipped}>
          {c.skipped.map((why) => (
            <li key={why}>{why}</li>
          ))}
        </ul>
      ) : null}
      {c.problem === undefined ? (
        <>
          <p className="field-help">{W.convertSays(c.backups)}</p>
          <button
            type="button"
            className="action"
            data-primary
            aria-disabled={busy || undefined}
            onClick={busy ? undefined : onConvert}
          >
            {W.convert}
          </button>
        </>
      ) : (
        <p role="alert">{W.cantConvert(c.problem)}</p>
      )}
      {c.discard === undefined ? null : asking ? (
        <fieldset className="cl-ask" aria-label={W.discard} ref={question}>
          <p>{W.discardSays(c.waiting.length, c.discard)}</p>
          <div className="pic-bar">
            <button
              type="button"
              className="action"
              data-danger
              aria-disabled={busy || undefined}
              onClick={
                busy
                  ? undefined
                  : () => {
                      setAsking(false);
                      onDiscard();
                    }
              }
            >
              {W.discard}
            </button>
            <button type="button" className="action" ref={keep} onClick={() => setAsking(false)}>
              {W.keep}
            </button>
          </div>
        </fieldset>
      ) : (
        <button
          type="button"
          className="action"
          ref={asker}
          aria-disabled={busy || undefined}
          onClick={() => busy || setAsking(true)}
        >
          {W.discard}
        </button>
      )}
    </section>
  );
};

/** The rows as Convert leaves them, to look at only. */
const AsConverted = ({ layout }: { readonly layout: GalleryLayout }) => {
  const rows = layout.page?.rows ?? [];
  return (
    <>
      <p className="quiet">{W.asConverted}</p>
      {rows.length ? (
        <ul className="checks" aria-label={WORDS.rows}>
          {rows.map((r) => {
            const words = rowWords(r);
            return (
              <li key={r.id} className={r.under ? "under" : undefined}>
                {words.name}
                {words.detail ? `: ${words.detail}` : ""}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="quiet">{W.noRows}</p>
      )}
    </>
  );
};

/** A screen's heading, which takes the focus as the screen opens. */
const Head = ({ text }: { readonly text: string }) => {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <h3 className="live-head" tabIndex={-1} ref={ref}>
      {text}
    </h3>
  );
};

/** A row's screen, as its part registered it, or word that it has none yet. */
const RowScreen = (props: EditorProps) => {
  const editor = editorOf(props.row.kind);
  return editor ? createElement(editor, props) : <p className="quiet">{WORDS.noFields}</p>;
};

/**
 * gallery.yaml's turn: the version the last write left and the writes still to go, shared by every
 * part of a gallery's screen that writes the file (its details, its page), so each write goes over
 * the latest version, whichever part made the one before it.
 */
export interface YamlTurn {
  stamp: string | undefined;
  queue: Promise<void>;
}

/** A turn with nothing written yet: the first write goes over the version read. */
export const yamlTurn = (): YamlTurn => ({ stamp: undefined, queue: Promise.resolve() });

/** What a gallery's own screen draws around its page. */
export interface Around {
  readonly head: ReactNode;
  readonly topFirst?: ReactNode;
  readonly between?: ReactNode;
  readonly after?: ReactNode;
  /** Told the way back from a row's screen while one is open, for the panel's own Back. */
  readonly onRow?: (back: (() => void) | undefined) => void;
}

/** A gallery's Page screen. */
export const GalleryPage = ({
  path,
  title,
  first,
  onBack,
  around,
  turn,
}: {
  readonly path: string;
  readonly title: string;
  /** The page as read, to start from, and again when it is read again. */
  readonly first: GalleryLayout;
  readonly onBack: () => void;
  /** gallery.yaml's turn, where the screen around the page writes the file too. */
  readonly turn?: RefObject<YamlTurn>;
  /**
   * The gallery's own screen around the page: its head in place of Back and the heading, its
   * details in Top, its Links between Top and Body, and what follows. Without it, the page is a
   * screen of its own.
   */
  readonly around?: Around;
}) => {
  const [layout, setLayout] = useState(first);
  const [at, setAt] = useState<At>({ name: "rows" });
  const [said, setSaid] = useState<Said>();
  const [typing, setTyping] = useState<Typing>();
  // Writes go one at a time, each over the version the one before it left: the page's own, and
  // those of the screen around it, which write the same file.
  const latest = useRef(first);
  const ownTurn = useRef<YamlTurn>(yamlTurn());
  const turnRef = turn ?? ownTurn;
  const busy = said?.kind === "saving";
  // The page read again, after a write from the screen around it: taken when it is the version
  // the last write left, so a read that comes back late never undoes a newer write.
  useEffect(() => {
    if (first === latest.current) return;
    const { stamp } = turnRef.current;
    if (stamp !== undefined && first.stamp !== stamp) return;
    latest.current = first;
    // oxlint-disable-next-line react/set-state-in-effect -- the file, read again outside
    setLayout(first);
  }, [first, turnRef]);

  const run = useCallback(
    (
      call: (now: GalleryLayout) => Promise<{ layout: GalleryLayout; moved: boolean }>,
      done: Said,
    ) => {
      const step = async (): Promise<void> => {
        setSaid({ kind: "saving" });
        try {
          const now = latest.current;
          const { stamp } = turnRef.current;
          const wrote = await call(
            stamp === undefined || stamp === now.stamp ? now : { ...now, stamp },
          );
          latest.current = wrote.layout;
          turnRef.current.stamp = wrote.layout.stamp;
          setLayout(wrote.layout);
          setSaid(wrote.moved ? { kind: "moved" } : done);
        } catch (e) {
          setSaid({ kind: "failed", message: (e as Error).message });
        }
      };
      turnRef.current.queue = turnRef.current.queue.then(step);
    },
    [turnRef],
  );
  const save = useCallback(
    (edits: readonly Edit[]) =>
      run((now) => write("/clients/layout", { path, stamp: now.stamp, edits }, "PUT"), {
        kind: "written",
      }),
    [path, run],
  );
  // Edits made from the page as the writes before it left it, so two in a row never cross.
  const saveBy = useCallback(
    (make: MakeEdits) =>
      run(
        async (now) => {
          const edits = now.page ? make(now.page) : undefined;
          if (!edits?.length) return { layout: now, moved: false };
          return write("/clients/layout", { path, stamp: now.stamp, edits }, "PUT");
        },
        { kind: "written" },
      ),
    [path, run],
  );
  const go = (screen: Screen): void => {
    if (screen.name === "row") setAt({ name: "row", row: screen.row });
    else setAt({ name: "rows", ...(at.name === "row" ? { from: at.row } : {}) });
  };

  const page = layout.page;
  const row = at.name === "row" ? page?.rows.find((r) => r.id === at.row) : undefined;
  const onRow = around?.onRow;
  const rowOpen = row?.id;
  useEffect(() => {
    onRow?.(rowOpen === undefined ? undefined : () => setAt({ name: "rows", from: rowOpen }));
    // Gone from the screen, it has no row to step back from: the way back isn't kept past it.
    return () => onRow?.(undefined);
  }, [onRow, rowOpen]);
  const ready = page !== undefined && !layout.converting;

  return (
    <section className="cl-one" aria-label={around ? W.galleryOf(title) : W.layoutOf(title)}>
      {row && page ? (
        <>
          {around?.onRow ? null : (
            <button type="button" className="action" onClick={() => go({ name: "page" })}>
              {around ? W.backTo(title) : W.backToPage}
            </button>
          )}
          <Head key={row.id} text={rowHeading(row)} />
          <RowScreen
            page={page}
            row={row}
            save={save}
            saveBy={saveBy}
            typing={typing}
            onTyping={setTyping}
            go={go}
          />
          {row.kind === "section" ? (
            // A section's own screen says too when no photo meets its rule.
            <Unmatched
              path={path}
              needs={(layout.needs ?? []).filter((n) => n.section === row.text)}
              stamp={layout.stamp}
            />
          ) : null}
        </>
      ) : (
        <>
          {around ? (
            around.head
          ) : (
            <>
              <button type="button" className="action" onClick={onBack}>
                {W.backTo(title)}
              </button>
              {at.name === "rows" && at.from !== undefined ? (
                <h3 className="live-head">{W.layoutOf(title)}</h3>
              ) : (
                // Once Convert or Discard takes its question away, the focus goes back to the heading.
                <Head key={layout.converting ? "converting" : "ready"} text={W.layoutOf(title)} />
              )}
              <p className="quiet">{W.layoutHelp}</p>
            </>
          )}
          {layout.problems ? <p role="alert">{W.unreadable(layout.problems.join("; "))}</p> : null}
          {layout.folder === undefined ? <p className="quiet">{W.attachLayout}</p> : null}
          {layout.folder !== undefined && !layout.here ? (
            <p className="quiet">{W.unplugged(layout.folder)}</p>
          ) : null}
          <Converting
            layout={layout}
            busy={busy}
            onConvert={() =>
              run((now) => write("/clients/layout/convert", { path, stamp: now.stamp }, "POST"), {
                kind: "converted",
              })
            }
            onDiscard={() =>
              run(() => write("/clients/layout/discard", { path }, "POST"), {
                kind: "discarded",
              })
            }
          />
          {layout.converting ? <AsConverted layout={layout} /> : null}
          {ready ? (
            <>
              {page.rows.length ? null : <p className="quiet">{W.noRows}</p>}
              <PageRows
                page={page}
                cameFrom={at.name === "rows" ? at.from : undefined}
                go={go}
                save={save}
                saveBy={saveBy}
                topFirst={around?.topFirst}
                between={around?.between}
              />
              <Unmatched path={path} needs={layout.needs ?? []} stamp={layout.stamp} />
            </>
          ) : (
            // Until its page can be laid out, the gallery still shows its details and Links.
            <>
              {around?.topFirst}
              {around?.between}
            </>
          )}
          {layout.kept?.length ? <p className="field-help">{W.kept(layout.kept)}</p> : null}
          {around?.after}
        </>
      )}
      {said ? (
        said.kind === "failed" ? (
          <p role="alert">{saidWords(said)}</p>
        ) : (
          <output>{saidWords(said)}</output>
        )
      ) : null}
    </section>
  );
};

/** What a gallery's photos carry, to check its sections' rules against. */
interface Carried {
  readonly tags: ReadonlySet<string>;
  readonly towns: ReadonlySet<string>;
}

/** What the photos carry: each tag at every level, by group, and the towns they were taken in. */
export const carriedOf = (pictures: readonly Picture[]): Carried => ({
  tags: new Set(
    pictures.flatMap((p) =>
      (["who", "what", "scene"] as const).flatMap((g) =>
        allLevels(p.facts[g]).map((t) => `${g}:${t}`),
      ),
    ),
  ),
  towns: new Set(pictures.flatMap((p) => (p.facts.town ? [p.facts.town] : []))),
});

/** The needs no photo meets: Send stops on each. A gallery's photos carry no camera. */
export const unmatchedOf = (needs: readonly Need[], carried: Carried): Need[] =>
  needs.filter((n) =>
    n.group === "camera"
      ? true
      : n.group === "places"
        ? !carried.towns.has(n.value)
        : !carried.tags.has(`${n.group}:${n.value}`),
  );

/**
 * Says at once which section's rule no photo meets, as Send would refuse it, read again after
 * each write.
 */
const Unmatched = ({
  path,
  needs,
  stamp,
}: {
  readonly path: string;
  readonly needs: readonly Need[];
  readonly stamp: string;
}) => {
  const [carried, setCarried] = useState<Carried>();
  const [unread, setUnread] = useState<string>();
  useEffect(() => {
    if (!needs.length) return undefined;
    let live = true;
    // A read the page no longer wants stops, so the app stops reading for it.
    const gone = new AbortController();
    readJson<{ pictures: Picture[] }>(
      `/albums/media?${new URLSearchParams({ id: path })}`,
      { signal: gone.signal },
      MANAGE_API,
    )
      .then((got) => {
        if (live) {
          setUnread(undefined);
          setCarried(carriedOf(got.pictures));
        }
        return undefined;
      })
      // Photos that can't be read now are checked by Send itself; this says why they weren't here.
      .catch((e: unknown) => live && setUnread((e as Error).message));
    return () => {
      live = false;
      gone.abort();
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- read again after each write
  }, [path, stamp, needs.length]);
  const missed = carried ? unmatchedOf(needs, carried) : [];
  if (unread !== undefined && needs.length)
    return <p className="quiet">{W.unmatchedUnread(unread)}</p>;
  if (!missed.length) return null;
  return (
    <div className="cl-unmatched">
      <p>{W.unmatchedHead}</p>
      <ul className="checks">
        {missed.map((n) => (
          <li key={`${n.section}|${n.group}|${n.value}`}>
            {W.unmatched(n.section, n.group, n.value)}
          </li>
        ))}
      </ul>
    </div>
  );
};

/** Reads a gallery's page. */
export const readLayout = (path: string): Promise<GalleryLayout> =>
  readJson<GalleryLayout>(
    `/clients/layout?${new URLSearchParams({ path })}`,
    undefined,
    MANAGE_API,
  );
