// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Fast tagging, as the window shows it: the tag box for the pictures picked, the quick tags on
 * keys 1 to 9, and paint. Other parts mount these too: the selection bar's Tag, the selection
 * panel's Tags, and In view's pinned quick tags.
 *
 * @module
 */

import type { Picture } from "../api.ts";
import { usePicked } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { allHave, leafOf, tagText, toggleChange } from "./model.ts";
import { KEYS, useSession } from "./session.ts";
import { TagBox, useTagged } from "./TagBox.tsx";
import "./tags.css";

export { TagBox, useTagged } from "./TagBox.tsx";
export { useTagKeys } from "./keys.ts";

/**
 * The quick tags: each of keys 1 to 9 with its pinned tag, clicked or pressed to put it on the
 * pictures picked (or take it off when they all carry it); pin the selection's tags to free keys.
 */
export const QuickTags = (props: { readonly pictures?: readonly Picture[] }) => {
  const picked = usePicked();
  const pictures = useTagged(props.pictures ?? picked);
  const [, store] = useStore((s) => s.album);
  const [pinned, session] = useSession((s) => s.pinned);
  const [recent] = useSession((s) => s.recent);
  const free = pinned.filter((t) => !t).length;
  const toPin = recent.filter((t) => !pinned.includes(t));
  return (
    <div className="quick-tags">
      <h3>Quick tags</h3>
      <ol>
        {Array.from({ length: KEYS }, (_, i) => {
          const tag = pinned[i] as string;
          return (
            <li key={i}>
              <kbd>{i + 1}</kbd>
              {tag ? (
                <>
                  <button
                    type="button"
                    className="chip"
                    title={tagText(tag)}
                    aria-pressed={allHave(pictures, tag)}
                    disabled={!pictures.length}
                    onClick={() => {
                      const made = toggleChange(pictures, tag);
                      if (made) store.addChange(made);
                    }}
                  >
                    {leafOf(tag)}
                  </button>
                  <button
                    type="button"
                    className="chip-off"
                    aria-label={`Unpin ${tagText(tag)}`}
                    onClick={() => session.unpin(i + 1)}
                  >
                    ×
                  </button>
                </>
              ) : (
                <span className="muted">Free</span>
              )}
            </li>
          );
        })}
      </ol>
      {free > 0 && toPin.length > 0 && (
        <p className="pin-from">
          Pin:{" "}
          {toPin.map((t) => (
            <button
              key={t}
              type="button"
              className="chip"
              title={tagText(t)}
              onClick={() => session.pin(t)}
            >
              {leafOf(t)}
            </button>
          ))}
        </p>
      )}
    </div>
  );
};

/** Paint: the tags it puts on, and the switch. */
export const PaintTags = () => {
  const [painting, session] = useSession((s) => s.painting);
  return (
    <div className="paint-tags">
      <h3>Paint</h3>
      <p className="muted">
        Click or drag across pictures to put these on; hold ⌥ to take them off.
      </p>
      <TagBox pictures={[]} palette />
      <button
        type="button"
        className={painting ? "btn btn--primary btn--sm" : "btn btn--sm"}
        aria-pressed={painting}
        aria-keyshortcuts="B"
        onClick={() => session.paint(!painting)}
      >
        {painting ? "Stop painting" : "Paint"}
      </button>
    </div>
  );
};

/** Everything for tagging the pictures picked: the box, quick tags and paint. */
export const Tagging = () => {
  const picked = usePicked();
  return (
    <div className="tagging">
      <h2>
        {picked.length
          ? `Tags for ${picked.length} ${picked.length === 1 ? "picture" : "pictures"}`
          : "Tags"}
      </h2>
      {picked.length ? (
        <TagBox pictures={picked} />
      ) : (
        <p className="muted">Pick pictures to tag them.</p>
      )}
      <QuickTags pictures={picked} />
      <PaintTags />
    </div>
  );
};
