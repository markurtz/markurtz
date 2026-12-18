// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { MouseEvent } from "react";
import { cloudThumbUrl, type Picture, type Status, thumbUrl } from "../api.ts";
import type { PickHow } from "../store/store.ts";
import { nameOf } from "../store/media.ts";
import { StatusMark, SyncMark, WhereMark } from "./marks.tsx";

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
 * One picture as a tile: its thumbnail (the cloud's blurred preview behind it while it loads), its
 * name, and its marks: where it is, how the next Sync changes it, a dashed teal corner for a
 * suggestion waiting, an amber dot for a change not saved, a triangle for a warning, and its
 * status when given. A film says so. Click picks; double click opens it.
 */
export const Tile = (props: {
  readonly picture: Picture;
  readonly selected: boolean;
  readonly focused?: boolean;
  /** Its height in pixels; its width keeps the picture's shape. */
  readonly size?: number;
  readonly suggestion?: boolean;
  readonly changed?: boolean;
  /** Why it needs a look, when it does. */
  readonly warning?: string | undefined;
  /** Its status with the open album, and why, when the view shows it. */
  readonly status?: Status | undefined;
  readonly why?: readonly string[] | undefined;
  readonly onPick: (how: PickHow) => void;
  readonly onOpen?: () => void;
}) => {
  const p = props.picture;
  const src = pictureThumb(p);
  const ratio = p.width && p.height ? p.width / p.height : 1;
  // A 360 camera's own film shows as a film too, though only its export can be sent.
  const lead = p.stack?.files[0]?.kind;
  const film = p.cloud?.kind === "video" || lead === "video" || lead === "source";
  return (
    <button
      type="button"
      className="tile"
      data-id={p.id}
      aria-pressed={props.selected}
      data-focus={props.focused || undefined}
      data-suggestion={props.suggestion || undefined}
      data-changed={props.changed || undefined}
      style={
        props.size === undefined
          ? undefined
          : { height: props.size, width: Math.round(props.size * ratio) }
      }
      onClick={(e) => props.onPick(pickOf(e))}
      onDoubleClick={props.onOpen}
    >
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          style={p.cloud?.preview ? { backgroundImage: `url("${p.cloud.preview}")` } : undefined}
        />
      ) : (
        <span className="tile-none" aria-hidden="true" />
      )}
      <span className="name">{nameOf(p)}</span>
      <span className="tile-marks">
        <WhereMark where={p.where} />
        {props.status && <StatusMark status={props.status} why={props.why} />}
        {p.mark && <SyncMark mark={p.mark} />}
        {film && <span className="tile-film">Film</span>}
        {props.warning && (
          <span className="tile-warning" title={props.warning}>
            <span className="vh">{props.warning}</span>
          </span>
        )}
      </span>
    </button>
  );
};
