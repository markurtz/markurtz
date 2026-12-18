// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The map: the pictures shown that have local files, on the map that places them by hand.
 *
 * @module
 */

import { useMemo } from "react";
import { MapView as FolderMap } from "../../MapView.tsx";
import { useShell } from "../../shell/context.ts";
import { stacksOf, usePicked, useShown } from "../../store/media.ts";
import { useStore } from "../../store/store.ts";

export const MapView = () => {
  const shown = useShown();
  const picked = usePicked();
  const [album, store] = useStore((s) => s.album);
  const [focus] = useStore((s) => s.focus);
  const { review } = useShell();
  const stacks = useMemo(() => stacksOf(shown), [shown]);
  return (
    <FolderMap
      folder={album ?? ""}
      stacks={stacks}
      picked={stacksOf(picked)}
      focus={focus}
      guesses={[]}
      onPick={(id, how) =>
        store.pick(
          id,
          how,
          stacks.map((s) => s.id),
        )
      }
      onPreview={review}
    />
  );
};
