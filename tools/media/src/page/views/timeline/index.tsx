// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The timeline: the pictures shown that have local files, a lane per camera.
 *
 * @module
 */

import { useMemo } from "react";
import { useShell } from "../../shell/context.ts";
import { TimelineView as CameraTimeline } from "../../TimelineView.tsx";
import { stacksOf, useMedia, useShown } from "../../store/media.ts";
import { useStore } from "../../store/store.ts";

export const TimelineView = () => {
  const shown = useShown();
  const media = useMedia();
  const [selected, store] = useStore((s) => s.selected);
  const { review } = useShell();
  const stacks = useMemo(() => stacksOf(shown), [shown]);
  const all = useMemo(() => stacksOf(media.data?.pictures ?? []), [media.data]);
  return (
    <CameraTimeline
      stacks={stacks}
      all={all}
      selected={selected}
      onPick={(id, how) => store.pick(id, how)}
      onPreview={review}
    />
  );
};
