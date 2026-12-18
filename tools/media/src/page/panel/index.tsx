// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The right column with pictures picked: the inspector for those with local files, and the
 * cloud's facts for a picture only the cloud has.
 *
 * @module
 */

import { useState } from "react";
import { Inspector, type Section } from "../Inspector.tsx";
import { useShell } from "../shell/context.ts";
import { nameOf, stacksOf, useMedia, usePicked } from "../store/media.ts";
import { useStore } from "../store/store.ts";

export const SelectionPanel = () => {
  const picked = usePicked();
  const media = useMedia();
  const [focus] = useStore((s) => s.focus);
  const [section, setSection] = useState<Section>();
  const { review, writes } = useShell();
  // A write done, the editor that made it closes.
  const [seen, setSeen] = useState(writes);
  if (seen !== writes) {
    setSeen(writes);
    setSection(undefined);
  }
  const focused = picked.find((p) => p.id === focus) ?? picked[0];
  if (focused && !focused.stack)
    return (
      <aside className="inspector" aria-label="Picked">
        <h2>{nameOf(focused)}</h2>
        <dl>
          {(["title", "alt", "town", "country", "taken"] as const).map((f) =>
            focused.facts[f] ? (
              <div key={f}>
                <dt>{f}</dt>
                <dd>{focused.facts[f]}</dd>
              </div>
            ) : null,
          )}
        </dl>
      </aside>
    );
  return (
    <Inspector
      stack={focused?.stack}
      section={section}
      onSection={setSection}
      picked={stacksOf(picked)}
      all={stacksOf(media.data?.pictures ?? [])}
      onPreview={review}
    />
  );
};
