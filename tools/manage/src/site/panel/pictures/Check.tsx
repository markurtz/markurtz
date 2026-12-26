// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Check: a look, read only, at what the page's pictures do at Publish. What goes up (thumbnails and
 * a count), what is blocked (each naming what it needs, and opening Fill in on that picture), what
 * leaves the site, and the page and files: the edits waiting for the originals. Nothing is edited
 * here; its two actions are Save originals only, which writes the edits into the files without
 * publishing, and Discard edits. Publish itself is the panel's, in its foot. A client gallery has
 * the same two actions over its Send.
 *
 * @module
 */

import { type ReactNode, useEffect, useState } from "react";
import { useDock } from "../kit/dock.ts";
import { BackTo, Thumbs, Tip } from "../kit/parts.tsx";
import { PICTURE_WORDS as PICTURE } from "../words.ts";
import { type Held, nameOf, thumbOf } from "./model.ts";
import { Mark, type Item, Thumb } from "./parts.tsx";
import { Save } from "./Save.tsx";
import { goesUp } from "./stages.ts";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** Discard edits, asked once more: typed words go with it. Keep or Escape leaves them. */
const Discard = ({
  edits,
  onDiscard,
}: {
  readonly edits: number;
  readonly onDiscard: () => void;
}) => {
  // Asked, or back from asking: then focus is on Discard edits again.
  const [sure, setSure] = useState<"asked" | "back">();
  const back = (): void => {
    setSure("back");
  };
  if (sure !== "asked")
    return (
      <button
        type="button"
        className="pw-link"
        title={W.discardHow}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- back from the question it asked
        autoFocus={sure === "back"}
        onClick={() => setSure("asked")}
      >
        {W.discard}
      </button>
    );
  return (
    <fieldset className="pw-sure">
      <legend>{W.discardSure(edits)}</legend>
      <button
        type="button"
        className="pw-link danger"
        onClick={onDiscard}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          back();
        }}
      >
        {W.discard}
      </button>
      <button
        type="button"
        className="pw-link"
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the question's safe answer, asked by a click
        autoFocus
        onClick={back}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          back();
        }}
      >
        {W.keep}
      </button>
    </fieldset>
  );
};

/** How many edits wait, and how many files they go into. */
export const heldCounts = (held: readonly Held[]): { edits: number; files: number } => ({
  edits: held.length,
  files: new Set(
    held.flatMap((h) => [
      ...h.edit.files,
      ...(h.edit.cloud ?? []).map((c) => `${c.album}#${c.entry}`),
    ]),
  ).size,
});

/** The edits waiting by what they do, as their titles say it, each with how many. */
export const heldKinds = (held: readonly Held[]): [string, number][] => {
  const out = new Map<string, number>();
  for (const h of held) {
    const kind = W.editKind(h);
    out.set(kind, (out.get(kind) ?? 0) + 1);
  }
  return [...out];
};

/** A box of the Check stage: its heading, a count, and what it holds. */
const Box = ({
  title,
  count,
  warn = false,
  children,
}: {
  readonly title: string;
  readonly count: string;
  readonly warn?: boolean;
  readonly children: ReactNode;
}) => (
  <section className={warn ? "pw-check-box warn" : "pw-check-box"} aria-label={title}>
    <h3>
      {title}
      <small>{count}</small>
    </h3>
    {children}
  </section>
);

/** How many thumbnails Goes up shows before "+N". */
const UP_THUMBS = { panel: 8, wide: 12, full: 16 } as const;

/** The Check stage. */
export const Check = ({
  album,
  items,
  held,
  away,
  onHeld,
  onSaid,
  onDiscard,
  onFill,
  onScreen,
  send,
}: {
  readonly album: string;
  /** Every picture of the page, with its state. */
  readonly items: readonly Item[];
  readonly held: readonly Held[];
  /** Edits made on the site that wait for their pictures' folders. */
  readonly away: number;
  /** Changes the edits waiting, from what they are now: a write takes off what it wrote. */
  readonly onHeld: (change: (now: readonly Held[]) => readonly Held[]) => void;
  readonly onSaid: (words: string) => void;
  readonly onDiscard: () => void;
  /** Opens Fill in on the blocked pictures, or on one of them. */
  readonly onFill: (id?: string) => void;
  /**
   * Tells the panel a screen of the stage's own is open (Save originals), so its one Back steps
   * back to the stage. With none, the screen draws its own Back.
   */
  readonly onScreen: ((back: { to: string; back: () => void } | undefined) => void) | undefined;
  /**
   * A client gallery's Send, which says itself what goes up: it stands in for the boxes about
   * Publish, under the edits waiting for the originals and their two actions.
   */
  readonly send?: ReactNode;
}) => {
  const dock = useDock();
  const [saving, setSaving] = useState(false);
  const up = items.filter(goesUp);
  const leaving = items.filter((x) => x.state.leaving);
  const blocked = items.filter((x) => x.state.sync === "blocked");
  const { edits, files } = heldCounts(held);
  useEffect(() => {
    onScreen?.(saving ? { to: W.checkHead, back: () => setSaving(false) } : undefined);
  }, [saving, onScreen]);
  useEffect(() => () => onScreen?.(undefined), [onScreen]);
  if (saving)
    return (
      <>
        {onScreen ? null : <BackTo to={W.checkHead} onBack={() => setSaving(false)} />}
        <Save
          album={album}
          held={held}
          onBack={() => setSaving(false)}
          onHeld={onHeld}
          onDone={(words) => {
            // Save took off what it wrote: an edit that joined meanwhile still waits.
            onSaid(words);
            setSaving(false);
          }}
        />
      </>
    );
  const srcs = up.flatMap((x) => {
    const src = thumbOf(x.picture);
    return src ? [src] : [];
  });
  const goes = (
    <Box title={W.goesUp} count={W.picturesN(up.length)}>
      {up.length ? (
        <Thumbs srcs={srcs.slice(0, UP_THUMBS[dock])} total={up.length} size="md" />
      ) : (
        <p className="pw-quiet">{W.checkSays(0)}</p>
      )}
    </Box>
  );
  const blocks = blocked.length ? (
    <Box title={W.blockedHead} count={W.blockedCount(blocked.length)} warn>
      <ul className="pw-check-lines">
        {blocked.map((x) => (
          <li key={x.picture.id}>
            <Thumb picture={x.picture} className="pw-check-thumb" />
            <b>{nameOf(x.picture)}</b>
            {x.state.syncWhy ? <Mark kind="blocked" words={x.state.syncWhy} /> : null}
            <span className="pw-bar-gap" />
            <button
              type="button"
              className="pw-link"
              aria-label={W.fillInOn(nameOf(x.picture))}
              onClick={() => onFill(x.picture.id)}
            >
              {W.fillIn}
            </button>
          </li>
        ))}
      </ul>
      {blocked.length > 1 ? (
        <button type="button" className="pw-link" onClick={() => onFill()}>
          {W.fillInAll(blocked.length)}
        </button>
      ) : null}
    </Box>
  ) : null;
  const leaves = leaving.length ? (
    <Box title={W.leavesSite} count={W.picturesN(leaving.length)}>
      <ul className="pw-check-lines">
        {leaving.map((x) => (
          <li key={x.picture.id}>
            <Thumb picture={x.picture} className="pw-check-thumb" />
            <b>{nameOf(x.picture)}</b>
            <small>{W.offWhy.leaving}</small>
          </li>
        ))}
      </ul>
    </Box>
  ) : null;
  const page = (
    <Box title={W.pageAndFiles} count={edits ? W.originalsN(edits, files) : ""}>
      {edits ? (
        <ul className="pw-check-lines">
          {heldKinds(held).map(([kind, n]) => (
            <li key={kind}>
              <b>{kind}</b>
              <small>{W.editsN(n)}</small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pw-quiet">{W.originalsNone}</p>
      )}
      {away ? <p className="pw-quiet">{PICTURE.waitAway(away)}</p> : null}
    </Box>
  );
  const actions = (
    <div className="pw-go">
      {edits ? <Discard edits={edits} onDiscard={onDiscard} /> : null}
      <span className="pw-bar-gap" />
      <button
        type="button"
        className="pw-button"
        disabled={!edits}
        title={W.saveOriginalsHow}
        onClick={() => setSaving(true)}
      >
        {W.saveOriginals}
      </button>
    </div>
  );
  if (send)
    return (
      <section className="pw-check" aria-label={W.checkHead}>
        {edits || away ? (
          <>
            {page}
            {actions}
          </>
        ) : null}
        {send}
      </section>
    );
  return (
    <section className="pw-check" aria-label={W.checkHead}>
      <p className="pw-check-head">
        <b>{W.checkWhat}</b>
        <Tip text={W.checkHow} />
      </p>
      {dock === "panel" ? (
        <>
          {goes}
          {blocks}
          {leaves}
          {page}
        </>
      ) : (
        // Nothing blocked: what goes takes the whole width, with no empty column beside it.
        <div className="pw-check-grid" data-one={blocks ? undefined : ""}>
          <div>
            {goes}
            {leaves}
            {page}
          </div>
          {blocks ? <div>{blocks}</div> : null}
        </div>
      )}
      {actions}
    </section>
  );
};
