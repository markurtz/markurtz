// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What needs a look on the page, above it: a page document that can't be edited here and why, edits
 * made on a page that changed since, sections whose rule takes no picture ("Unmatched section"),
 * and blocks whose picture is gone or leaves at the next Sync. Then the sections in the order
 * they match, each to move up or down.
 *
 * @module
 */

import { sectionOf, unmatched } from "@markurtz/page-format/compose";
import type { ItemRef } from "@markurtz/page-format/schema";
import { useMemo } from "react";
import { IconButton } from "../../shared/Tip.tsx";
import { useStore } from "../../store/store.ts";
import { usePageView } from "./context.ts";
import { BLOCK_NAMES, blockWords, looseBlocks, onSite, refWords, ruleWords } from "./model.ts";

/** One notice: what it is, why, and what can be done. */
const Notice = (props: {
  readonly title: string;
  readonly children?: React.ReactNode;
  readonly actions?: React.ReactNode;
  readonly tone?: "problem";
}) => (
  <div className={props.tone ? "page-notice problem" : "page-notice"}>
    <div className="page-notice-text">
      <strong>{props.title}</strong>
      {props.children}
    </div>
    {props.actions && <div className="page-notice-actions">{props.actions}</div>}
  </div>
);

/** The notices. */
export const Notices = () => {
  const { doc, page, open } = usePageView();
  const [selected] = useStore((s) => s.selected);
  // The view shows once the page is read.
  const state = doc.state as NonNullable<typeof doc.state>;
  const { layout } = doc.now;
  const empty = useMemo(() => new Set(unmatched(layout, page.items)), [layout, page.items]);
  const loose = useMemo(() => looseBlocks(layout, page), [layout, page]);
  const one = [...page.pictures].filter(([ref, p]) => onSite(ref) && selected.has(p.id));
  const by = one.length === 1 ? (one[0]?.[0] as ItemRef) : undefined;
  return (
    <>
      {state.page.problems.length > 0 && (
        <Notice tone="problem" title={`${state.page.file ?? "The page"} can't be edited here.`}>
          <ul>
            {state.page.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <p className="muted">Fix the file by hand; the page shows here again once it reads.</p>
        </Notice>
      )}
      {doc.stale && (
        <Notice
          tone="problem"
          title="The page changed since these edits were made."
          actions={
            <>
              <button type="button" className="btn btn--sm btn--primary" onClick={doc.rebase}>
                Keep my edits on it
              </button>
              <button type="button" className="btn btn--sm btn--danger" onClick={doc.discard}>
                Discard my edits
              </button>
            </>
          }
        >
          <p>Sync won't write them until they are laid over the page as it is now.</p>
          {doc.now.skipped.length > 0 && (
            <ul>
              {doc.now.skipped.map((s) => (
                <li key={s.edit.title}>
                  {s.edit.title}: {s.why}. It would be dropped.
                </li>
              ))}
            </ul>
          )}
        </Notice>
      )}
      {layout.sections
        .filter((s) => empty.has(s.id))
        .map((s) => (
          <Notice
            key={s.id}
            title={`Unmatched section: ${s.title ?? s.id}`}
            actions={
              doc.editable && (
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => open({ kind: "section", section: s })}
                >
                  Edit…
                </button>
              )
            }
          >
            <p>Its rule takes no picture, so the page doesn't show it. {ruleWords(s.rule)}.</p>
          </Notice>
        ))}
      {loose.map(({ block, why }) => (
        <Notice
          key={block.id}
          title={`${BLOCK_NAMES[block.type]} with nothing to sit by: "${blockWords(block)}"`}
          actions={
            doc.editable && (
              <>
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={by === undefined}
                  title="Select one picture on the site"
                  onClick={() =>
                    doc.edit({
                      op: "block",
                      title: `Move ${BLOCK_NAMES[block.type].toLowerCase()} after ${refWords(by as ItemRef, page.pictures)}`,
                      id: block.id,
                      set: { at: { after: by as ItemRef } },
                    })
                  }
                >
                  Move after the picture selected
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--danger"
                  onClick={() =>
                    doc.edit({
                      op: "remove-block",
                      title: `Delete ${BLOCK_NAMES[block.type].toLowerCase()} "${blockWords(block)}"`,
                      id: block.id,
                    })
                  }
                >
                  Delete
                </button>
              </>
            )
          }
        >
          <p>{why} The site's build fails on it.</p>
        </Notice>
      ))}
    </>
  );
};

/** The sections in the order they match: a picture goes to the first whose rule takes it. */
export const SectionList = () => {
  const { doc, page, pick, picked } = usePageView();
  const { layout } = doc.now;
  const counts = useMemo(() => {
    const owner = sectionOf(layout.sections, page.items);
    const n = new Map<string, number>();
    for (const id of owner.values()) n.set(id, (n.get(id) ?? 0) + 1);
    return n;
  }, [layout.sections, page.items]);
  if (!layout.sections.length) return null;
  const written = layout.flow === "written";
  const move = (id: string, index: number, words: string): void => {
    doc.edit({ op: "move-section", title: words, id, index });
  };
  return (
    <section className="page-sections" aria-label="Sections">
      <h2>{written ? "Sections" : "Sections, in the order they match"}</h2>
      <ol>
        {layout.sections.map((s, i) => {
          const name = s.title ?? s.id;
          const n = counts.get(s.id) ?? 0;
          return (
            <li key={s.id} data-picked={picked === s.id || undefined}>
              <button type="button" className="page-section-link" onClick={() => pick(s.id)}>
                <span className="truncate">{name}</span>
              </button>
              <small className="muted truncate">{ruleWords(s.rule)}</small>
              {!written &&
                (n ? (
                  <span className="count">{n}</span>
                ) : (
                  <span className="page-flag">Unmatched</span>
                ))}
              {doc.editable && (
                <span className="page-section-moves">
                  <IconButton
                    label={`Move ${name} up`}
                    disabled={i === 0}
                    onClick={() => move(s.id, i - 1, `Move section ${name} up`)}
                  >
                    ↑
                  </IconButton>
                  <IconButton
                    label={`Move ${name} down`}
                    disabled={i === layout.sections.length - 1}
                    onClick={() => move(s.id, i + 1, `Move section ${name} down`)}
                  >
                    ↓
                  </IconButton>
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};
