// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Fast tagging, as the right column shows it: the tag box for the pictures selected, the quick
 * tags on keys 1 to 9, and paint, with its bar over the pictures. The selection bar's Tag mounts
 * the tag box too.
 *
 * @module
 */

import type { Picture } from "../api.ts";
import { usePicked } from "../store/media.ts";
import { allHave, leafOf, tagText, toggleChange } from "./model.ts";
import { KEYS, useSession } from "./session.ts";
import { TagBox, useAddTags, useTagged } from "./TagBox.tsx";
import "./tags.css";

export { TagBox, useTagged } from "./TagBox.tsx";
export { useTagKeys } from "./keys.ts";

/**
 * The quick tags: each key of 1 to 9 that has a tag pinned, clicked or pressed to put it on the
 * pictures selected (or take it off when they all carry it); pin tags used lately to free keys.
 */
export const QuickTags = (props: { readonly pictures?: readonly Picture[] }) => {
  const picked = usePicked();
  const pictures = useTagged(props.pictures ?? picked);
  const addTags = useAddTags();
  const [pinned, session] = useSession((s) => s.pinned);
  const [recent] = useSession((s) => s.recent);
  const free = pinned.filter((t) => !t).length;
  const toPin = recent.filter((t) => !pinned.includes(t));
  return (
    <div className="quick-tags">
      <h3>Quick tags</h3>
      {free === KEYS ? (
        <p className="muted">Pin tags you use often to keys 1 to 9.</p>
      ) : (
        <ol>
          {pinned.flatMap((tag, i) =>
            tag
              ? [
                  <li key={tag}>
                    <kbd>{i + 1}</kbd>
                    <button
                      type="button"
                      className="chip"
                      title={tagText(tag)}
                      aria-pressed={allHave(pictures, tag)}
                      disabled={!pictures.length}
                      onClick={() => addTags(toggleChange(pictures, tag))}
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
                  </li>,
                ]
              : [],
          )}
        </ol>
      )}
      {free > 0 && toPin.length > 0 && (
        <p className="pin-from">
          Pin to a key:{" "}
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

/**
 * Paint tags: the switch, and while painting the tags it puts on, picked in their own box. While
 * painting, a bar over the pictures says what is painted ({@link PaintBar}).
 */
export const PaintTags = () => {
  const [painting, session] = useSession((s) => s.painting);
  return (
    <div className="paint-tags">
      <h3>Paint tags</h3>
      <p className="muted">
        Click or drag across pictures to put these tags on them; hold ⌥ to take them off.
      </p>
      {painting && <TagBox pictures={[]} palette />}
      <p>
        <button
          type="button"
          className={painting ? "btn btn--primary btn--sm" : "btn btn--sm"}
          aria-pressed={painting}
          aria-keyshortcuts="B"
          onClick={() => session.paint(!painting)}
        >
          {painting ? "Stop painting" : "Paint tags"}
        </button>
      </p>
    </div>
  );
};

/** While painting: what is painted, how, and Done. */
export const PaintBar = () => {
  const [painting, session] = useSession((s) => s.painting);
  const [palette] = useSession((s) => s.palette);
  if (!painting) return null;
  return (
    <div className="paint-bar">
      <span className="truncate">
        {palette.length
          ? `Painting: ${palette.map(leafOf).join(", ")}. Click pictures to tag them.`
          : "Painting: no tags yet. Add some under Paint tags in the right column."}
      </span>
      <button type="button" className="btn btn--sm" onClick={() => session.paint(false)}>
        Done <kbd>Esc</kbd>
      </button>
    </div>
  );
};
