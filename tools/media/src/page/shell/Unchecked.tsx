// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMedia } from "../store/media.ts";

/**
 * A banner over the pictures when the album's files couldn't be checked against it: why, and
 * Retry, which reads the album again; or, for an album with no record yet, which Retry can't
 * help, where to make it. Until then no picture has a Selection or Sync, and pictures only on the
 * site don't show.
 */
export const Unchecked = () => {
  const media = useMedia();
  const unchecked = media.data?.unchecked;
  if (!unchecked) return null;
  return (
    <section className="callout warn unchecked" aria-label="Album not checked" aria-live="polite">
      <p>
        {unchecked.noRecord
          ? "This album has no site record yet. Create it with New in the album list."
          : `Couldn't check this album: ${unchecked.reason}. Site-only pictures show once it's checked.`}
      </p>
      {!unchecked.noRecord && (
        <button
          type="button"
          className="btn btn--sm"
          disabled={media.isFetching}
          onClick={() => void media.refetch()}
        >
          Retry
        </button>
      )}
    </section>
  );
};
