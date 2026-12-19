// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMedia } from "../store/media.ts";

/**
 * A banner over the pictures when the album's files couldn't be checked against it: why, and
 * Retry, which reads the album again. Until then no picture has a Selection or Sync.
 */
export const Unchecked = () => {
  const media = useMedia();
  const unchecked = media.data?.unchecked;
  if (!unchecked) return null;
  return (
    <section className="callout warn unchecked" aria-label="Album not checked" aria-live="polite">
      <p>This album couldn't be checked: {unchecked.reason}</p>
      <button
        type="button"
        className="btn btn--sm"
        disabled={media.isFetching}
        onClick={() => void media.refetch()}
      >
        Retry
      </button>
    </section>
  );
};
