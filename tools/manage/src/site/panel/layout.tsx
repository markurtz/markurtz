// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery's Page screen: its gallery.yaml's page as rows, edited as a page of the site
 * is (the same rows, grips, Add a row and row screens), each change written into gallery.yaml at
 * once over the version read.
 *
 * A page laid out the old way, or with edits from the old media window waiting for it, is shown
 * as Convert would leave it, with Convert and where it keeps the files as they were; nothing is
 * written until Convert is pressed. Waiting edits can be discarded instead, behind a confirm.
 *
 * @module
 */

import { createElement, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { GalleryLayout } from "../clients/layout.ts";
import type { Edit } from "./api.ts";
import { MEDIA_API, readJson } from "./api.ts";
import { type EditorProps, editorOf } from "./registry.ts";
import type { Screen, Typing } from "./state.ts";
import { PageRows } from "./structure/PageRows.tsx";
import { CLIENT_WORDS as W, rowWords, WORDS } from "./words.ts";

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
  const res = await fetch(`${MEDIA_API}${path}`, {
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
          <button type="button" className="action" data-primary disabled={busy} onClick={onConvert}>
            {W.convert}
          </button>
        </>
      ) : (
        <p role="alert">{W.cantConvert(c.problem)}</p>
      )}
      {c.discard === undefined ? null : asking ? (
        <fieldset className="cl-ask" aria-label={W.discard}>
          <p>{W.discardSays(c.waiting.length, c.discard)}</p>
          <div className="pic-bar">
            <button
              type="button"
              className="action"
              data-danger
              disabled={busy}
              onClick={() => {
                setAsking(false);
                onDiscard();
              }}
            >
              {W.discard}
            </button>
            <button type="button" className="action" onClick={() => setAsking(false)}>
              {W.keep}
            </button>
          </div>
        </fieldset>
      ) : (
        <button type="button" className="action" disabled={busy} onClick={() => setAsking(true)}>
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

/** A gallery's Page screen. */
export const GalleryPage = ({
  path,
  title,
  first,
  onBack,
}: {
  readonly path: string;
  readonly title: string;
  /** The page as read, to start from. */
  readonly first: GalleryLayout;
  readonly onBack: () => void;
}) => {
  const [layout, setLayout] = useState(first);
  const [at, setAt] = useState<At>({ name: "rows" });
  const [said, setSaid] = useState<Said>();
  const [typing, setTyping] = useState<Typing>();
  // Writes go one at a time, each over the version the one before it left.
  const latest = useRef(first);
  const queue = useRef(Promise.resolve());
  const busy = said?.kind === "saving";

  const run = useCallback(
    (
      call: (now: GalleryLayout) => Promise<{ layout: GalleryLayout; moved: boolean }>,
      done: Said,
    ) => {
      const step = async (): Promise<void> => {
        setSaid({ kind: "saving" });
        try {
          const wrote = await call(latest.current);
          latest.current = wrote.layout;
          setLayout(wrote.layout);
          setSaid(wrote.moved ? { kind: "moved" } : done);
        } catch (e) {
          setSaid({ kind: "failed", message: (e as Error).message });
        }
      };
      queue.current = queue.current.then(step);
    },
    [],
  );
  const save = useCallback(
    (edits: readonly Edit[]) =>
      run((now) => write("/clients/layout", { path, stamp: now.stamp, edits }, "PUT"), {
        kind: "written",
      }),
    [path, run],
  );
  const go = (screen: Screen): void => {
    if (screen.name === "row") setAt({ name: "row", row: screen.row });
    else setAt({ name: "rows", ...(at.name === "row" ? { from: at.row } : {}) });
  };

  const page = layout.page;
  const row = at.name === "row" ? page?.rows.find((r) => r.id === at.row) : undefined;
  const ready = page !== undefined && !layout.converting;

  return (
    <section className="cl-one" aria-label={W.layoutOf(title)}>
      {row && page ? (
        <>
          <button type="button" className="action" onClick={() => go({ name: "page" })}>
            {W.backToPage}
          </button>
          <Head key={row.id} text={rowWords(row).name} />
          <RowScreen
            page={page}
            row={row}
            save={save}
            typing={typing}
            onTyping={setTyping}
            go={go}
          />
        </>
      ) : (
        <>
          <button type="button" className="action" onClick={onBack}>
            {W.backTo(title)}
          </button>
          {at.name === "rows" && at.from !== undefined ? (
            <h3 className="live-head">{W.layoutOf(title)}</h3>
          ) : (
            <Head text={W.layoutOf(title)} />
          )}
          <p className="quiet">{W.layoutHelp}</p>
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
              />
            </>
          ) : null}
          {layout.kept?.length ? <p className="field-help">{W.kept(layout.kept)}</p> : null}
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

/** Reads a gallery's page. */
export const readLayout = (path: string): Promise<GalleryLayout> =>
  readJson<GalleryLayout>(`/clients/layout?${new URLSearchParams({ path })}`, undefined, MEDIA_API);
