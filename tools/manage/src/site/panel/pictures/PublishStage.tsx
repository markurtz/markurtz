// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Publish stage of a page's pictures: what goes up (new, changed, taken off, and what is
 * blocked, with what it needs), and the edits waiting to be written into the originals. Publish
 * writes the originals, then opens the panel's Publish, which puts every page's changes live;
 * Save originals only writes them without publishing.
 *
 * @module
 */

import { useEffect, useState } from "react";
import { Icon } from "../kit/icons.tsx";
import { BackTo, Group, Row } from "../kit/parts.tsx";
import { PICTURE_WORDS as PICTURE } from "../words.ts";
import { type Held, nameOf } from "./model.ts";
import type { Item } from "./parts.tsx";
import { Save } from "./Save.tsx";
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
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the question's answer, asked by a click
        autoFocus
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

/** How many of a page's pictures change at Publish. */
export const publishCount = (items: readonly Item[], held: readonly Held[]): number =>
  items.filter(
    (x) => x.state.sync === "new" || x.state.sync === "changed" || x.picture.mark === "leaving",
  ).length + heldCounts(held).edits;

/** The Publish stage. */
export const PublishStage = ({
  album,
  items,
  held,
  away,
  onHeld,
  onSaid,
  onDiscard,
  onBlocked,
  onPublish,
  onScreen,
}: {
  readonly album: string;
  /** Every picture of the page, with its state. */
  readonly items: readonly Item[];
  readonly held: readonly Held[];
  /** Edits made on the site that wait for their pictures' folders. */
  readonly away: number;
  /** The edits still waiting, once a write has taken some off. */
  readonly onHeld: (left: readonly Held[]) => void;
  readonly onSaid: (words: string) => void;
  readonly onDiscard: () => void;
  /** Shows the blocked pictures in the Fill in stage. */
  readonly onBlocked: () => void;
  /** Opens the panel's Publish, which puts every page live. */
  readonly onPublish: () => void;
  /**
   * Tells the panel a screen of the stage's own is open (Save originals), so its one Back steps
   * back to the stage. With none, the screen draws its own Back.
   */
  readonly onScreen: ((back: { to: string; back: () => void } | undefined) => void) | undefined;
}) => {
  const [saving, setSaving] = useState<"only" | "publish">();
  const fresh = items.filter((x) => x.state.sync === "new");
  const changed = items.filter((x) => x.state.sync === "changed");
  const leaving = items.filter((x) => x.picture.mark === "leaving");
  const blocked = items.filter((x) => x.state.sync === "blocked");
  const { edits, files } = heldCounts(held);
  useEffect(() => {
    onScreen?.(saving ? { to: W.publishHead, back: () => setSaving(undefined) } : undefined);
  }, [saving, onScreen]);
  useEffect(() => () => onScreen?.(undefined), [onScreen]);
  if (saving)
    return (
      <>
        {onScreen ? null : <BackTo to={W.publishHead} onBack={() => setSaving(undefined)} />}
        <Save
          album={album}
          held={held}
          onBack={() => setSaving(undefined)}
          onHeld={onHeld}
          onDone={(words) => {
            onHeld([]);
            onSaid(words);
            const then = saving;
            setSaving(undefined);
            if (then === "publish") onPublish();
          }}
        />
      </>
    );
  const goes = [
    fresh.length ? W.newN(fresh.length) : "",
    changed.length ? W.changedN(changed.length) : "",
    leaving.length ? W.offN(leaving.length) : "",
  ].filter(Boolean);
  return (
    <div className="pw-publish">
      <Group label={W.goesUp}>
        <p className="pw-publish-line">{goes.length ? goes.join(" · ") : W.publishSays(0)}</p>
      </Group>
      {blocked.length ? (
        <Group label={W.blockedHead}>
          <Row
            icon="alert"
            label={W.blockedN(blocked.length)}
            preview={blocked
              .slice(0, 4)
              .map((x) => nameOf(x.picture))
              .join(", ")}
            onOpen={onBlocked}
          />
        </Group>
      ) : null}
      <Group
        label={W.originals}
        action={edits ? <Discard edits={edits} onDiscard={onDiscard} /> : undefined}
      >
        <p className="pw-publish-line" title={W.originalsHow}>
          {edits ? W.originalsN(edits, files) : W.originalsNone}
        </p>
        {away ? <p className="pw-quiet">{PICTURE.waitAway(away)}</p> : null}
      </Group>
      <div className="pw-go">
        <button
          type="button"
          className="pw-button"
          disabled={!edits}
          title={W.saveOriginalsHow}
          onClick={() => setSaving("only")}
        >
          {W.saveOriginals}
        </button>
        <button
          type="button"
          className="pw-button primary"
          title={W.publishHow}
          onClick={() => (edits ? setSaving("publish") : onPublish())}
        >
          <Icon name="upload" />
          {W.publishAll}
        </button>
      </div>
    </div>
  );
};
