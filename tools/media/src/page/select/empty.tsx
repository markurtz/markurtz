// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the middle shows before there are pictures to show: no album open yet, or an album with
 * no folder and nothing on the site, with Add a folder.
 *
 * @module
 */

import { pickFolders, useLocal, withFolders } from "../album/local.ts";
import { lastName } from "../model.ts";
import { Empty } from "../shared/Empty.tsx";
import { useShell } from "../shell/context.ts";
import { useAlbum } from "../store/media.ts";

/** No album open yet. */
export const NoAlbum = () => (
  <Empty title="Choose an album.">
    Pick one from the album switcher at the top. Its pictures show here, from the site and from its
    folders on this Mac.
  </Empty>
);

/** An album with no pictures: Add a folder when it has none, else that its folders are empty. */
export const EmptyAlbum = () => {
  const album = useAlbum().data;
  const { save } = useLocal();
  const { tell } = useShell();
  if (album?.attached.length)
    return (
      <Empty title="No pictures yet.">
        This album's folders have no pictures it includes, and the site has none.
      </Empty>
    );
  const add = async (): Promise<void> => {
    const picked = await pickFolders();
    if (!album || !picked.length) return;
    save.mutate((local) => withFolders(local, album.id, picked), {
      onSuccess: () =>
        tell({
          text: `${picked.length === 1 ? lastName(picked[0] as string) : `${picked.length} folders`} added to ${album.title}`,
        }),
      onError: (error) => tell({ text: `Not added: ${error.message}`, tone: "problem" }),
    });
  };
  return (
    <Empty
      title="No pictures yet."
      action={
        <button
          type="button"
          className="btn btn--primary"
          disabled={!album || save.isPending}
          onClick={() => void add()}
        >
          Add a folder…
        </button>
      }
    >
      Add a folder on this Mac to bring its pictures into the album.
    </Empty>
  );
};
