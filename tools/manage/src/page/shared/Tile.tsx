// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { type MouseEvent, useState } from "react";
import { cloudThumbUrl, type Picture, thumbUrl } from "../api.ts";
import { typeOf } from "../filters/attention.ts";
import { DOWNLOAD_NAMES, hasPrint, rangeOf } from "../filters/range.ts";
import { SELECTION_WORDS } from "../filters/states.ts";
import { type Marks, marksWords } from "../select/marks.ts";
import type { PickHow } from "../store/store.ts";
import { nameOf } from "../store/media.ts";
import { CloudMark, NoPreview, SyncBadge, WaitingMarks } from "./marks.tsx";
import { useTip } from "./Tip.tsx";
import "./tile.css";

/** How a click picks, by the keys held: Shift a range, Cmd (or Ctrl) toggles, else this alone. */
export const pickOf = (e: Pick<MouseEvent, "shiftKey" | "metaKey" | "ctrlKey">): PickHow =>
  e.shiftKey ? "range" : e.metaKey || e.ctrlKey ? "toggle" : "one";

/** Where a picture's thumbnail is: its leading local file's, else the cloud's copy. */
export const pictureThumb = (
  p: Picture,
  size: "thumb" | "preview" = "thumb",
): string | undefined => {
  const lead = p.stack?.files[0];
  if (lead) return thumbUrl(lead.file, size);
  if (p.cloud && p.cloud.kind !== "file") return cloudThumbUrl(p.cloud.ref);
  return undefined;
};

/**
 * A picture's thumbnail (the cloud's blurred preview behind it while it loads), or, with none or
 * one that won't load, the same quiet box every view shows for a picture it can't show.
 */
export const Thumb = (props: {
  readonly picture: Picture;
  readonly size?: "thumb" | "preview";
  /** A small box, as a table row has room for: no words in it. */
  readonly small?: boolean;
  /** The picture's name, shown in the box when there is no preview. */
  readonly name?: string;
  readonly className?: string;
}) => {
  const p = props.picture;
  const src = pictureThumb(p, props.size);
  const [failed, setFailed] = useState<string>();
  if (!src || failed === src)
    return (
      <NoPreview
        {...(props.small ? { small: true } : {})}
        {...(props.name ? { name: props.name } : {})}
      />
    );
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      {...(props.className ? { className: props.className } : {})}
      style={p.cloud?.preview ? { backgroundImage: `url("${p.cloud.preview}")` } : undefined}
      onError={() => setFailed(src)}
    />
  );
};

/**
 * One picture as a tile: its thumbnail and name, and its marks. Top left, what the next Sync does
 * (none when up to date); a cloud before the name for a picture only on the site; Skipped or
 * Excluded after it, with the picture dimmed; top right, a spark for a suggestion waiting, a blue dot for unsaved edits and an amber
 * count of what it is missing or has wrong. Hovering lists them in words. Picked, it has an outline
 * and a check mark. A film says so, and an HDR photo has a small HDR mark at the end of its name
 * line, bottom right, and a photo with a print file a Print mark beside it. Click picks; double click opens it.
 */
export const Tile = (props: {
  readonly picture: Picture;
  readonly selected: boolean;
  readonly focused?: boolean;
  /** Its height in pixels; its width keeps the picture's shape. */
  readonly size?: number;
  /** Its marks with the open album; none shows only its name. */
  readonly marks?: Marks;
  readonly onPick: (how: PickHow) => void;
  readonly onOpen?: () => void;
}) => {
  const p = props.picture;
  const name = nameOf(p);
  // A picture in a nested folder is named by its path there: the tile shows the file's own name.
  const leaf = name.slice(name.lastIndexOf("/") + 1);
  const ratio = p.width && p.height ? p.width / p.height : 1;
  const film = typeOf(p) === "film";
  const { marks } = props;
  const words = marks ? marksWords(marks).join(" · ") : undefined;
  const { props: tip, tip: shown } = useTip<HTMLButtonElement>(
    words ? `${name} · ${words}` : leaf === name ? undefined : name,
  );
  return (
    <>
      <button
        {...tip}
        type="button"
        className="tile"
        data-id={p.id}
        aria-pressed={props.selected}
        data-focus={props.focused || undefined}
        data-selection={marks?.selection}
        style={
          props.size === undefined
            ? undefined
            : { height: props.size, width: Math.round(props.size * ratio) }
        }
        onClick={(e) => props.onPick(pickOf(e))}
        onDoubleClick={props.onOpen}
      >
        <Thumb picture={p} />
        <span className="name">
          {marks?.location === "site" && <CloudMark />}
          <span className="truncate">{leaf}</span>
          {film && <span className="tile-film">Film</span>}
          {rangeOf(p) === "hdr" && <span className="tile-hdr">HDR</span>}
          {hasPrint(p) && <span className="tile-print">{DOWNLOAD_NAMES.print}</span>}
          {marks?.selection && marks.selection !== "included" && (
            <span className="tile-selection" aria-hidden="true">
              {SELECTION_WORDS[marks.selection].name}
            </span>
          )}
        </span>
        {words && <span className="vh">{words}</span>}
        <span className="tile-marks">
          {props.selected && <span className="tile-check" aria-hidden="true" />}
          {marks && <SyncBadge marks={marks} />}
          {marks && <WaitingMarks marks={marks} />}
        </span>
      </button>
      {shown}
    </>
  );
};
