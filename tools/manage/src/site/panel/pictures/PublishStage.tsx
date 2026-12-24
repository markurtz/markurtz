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

import { useState } from "react";
import { Icon } from "../kit/icons.tsx";
import { Group, Row, Sync } from "../kit/parts.tsx";
import { type Held, nameOf } from "./model.ts";
import type { Item } from "./parts.tsx";
import { Save } from "./Save.tsx";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** How many edits wait, and how many files they go into. */
export const heldCounts = (held: readonly Held[]): { edits: number; files: number } => ({
  edits: held.length,
  files: new Set(held.flatMap((h) => [...h.edit.files, ...(h.edit.cloud ?? []).map((c) => `${c.album}#${c.entry}`)])).size,
});

/** How many of a page's pictures change at Publish. */
export const publishCount = (items: readonly Item[], held: readonly Held[]): number =>
  items.filter((x) => x.state.sync === "new" || x.state.sync === "changed" || x.picture.mark === "leaving").length +
  heldCounts(held).edits;

/** The Publish stage. */
export const PublishStage = ({
  album,
  items,
  held,
  onHeld,
  onSaid,
  onDiscard,
  onBlocked,
  onPublish,
}: {
  readonly album: string;
  /** Every picture of the page, with its state. */
  readonly items: readonly Item[];
  readonly held: readonly Held[];
  /** The edits still waiting, once a write has taken some off. */
  readonly onHeld: (left: readonly Held[]) => void;
  readonly onSaid: (words: string) => void;
  readonly onDiscard: () => void;
  /** Shows the blocked pictures in the Fill in stage. */
  readonly onBlocked: () => void;
  /** Opens the panel's Publish, which puts every page live. */
  readonly onPublish: () => void;
}) => {
  const [saving, setSaving] = useState<"only" | "publish">();
  const fresh = items.filter((x) => x.state.sync === "new");
  const changed = items.filter((x) => x.state.sync === "changed");
  const leaving = items.filter((x) => x.picture.mark === "leaving");
  const blocked = items.filter((x) => x.state.sync === "blocked");
  const { edits, files } = heldCounts(held);
  if (saving)
    return (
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
    );
  const goes = [
    fresh.length ? W.newN(fresh.length) : "",
    changed.length ? W.changedN(changed.length) : "",
    leaving.length ? W.offN(leaving.length) : "",
  ].filter(Boolean);
  return (
    <div className="pw-publish">
      <Group label={W.goesUp}>
        <p className="pw-publish-line">
          {goes.length ? goes.join(" · ") : W.publishSays(0)}
        </p>
      </Group>
      {blocked.length ? (
        <Group label={W.blockedHead}>
          <Row
            icon="alert"
            label={W.blockedN(blocked.length)}
            preview={blocked.slice(0, 4).map((x) => nameOf(x.picture)).join(", ")}
            marks={<Sync state="blocked" {...(blocked[0]?.state.syncWhy ? { why: blocked[0].state.syncWhy } : {})} />}
            onOpen={onBlocked}
          />
        </Group>
      ) : null}
      <Group
        label={W.originals}
        action={
          edits ? (
            <button type="button" className="pw-link" title={W.discardHow} onClick={onDiscard}>
              {W.discard}
            </button>
          ) : undefined
        }
      >
        <p className="pw-publish-line" title={W.originalsHow}>
          {edits ? W.originalsN(edits, files) : W.originalsNone}
        </p>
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
