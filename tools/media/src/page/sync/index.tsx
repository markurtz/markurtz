// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album's one Sync button, with a line saying what it would do, and its preview: four lists
 * (To send, To update, To remove, To write back), each ticked whole or picture by picture. Taking
 * a picture out looks again without it, so the button always runs exactly the preview shown.
 *
 * @module
 */

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { type AlbumSync, answer, api, type Picture, type SyncLine } from "../api.ts";
import { label } from "../model.ts";
import { useShell } from "../shell/context.ts";
import { Dialog } from "../shared/Overlays.tsx";
import { pictureThumb } from "../shared/Tile.tsx";
import { useAlbum, useMedia } from "../store/media.ts";
import { Confirm, Host, Listed, useCloudRefresh } from "./jobs.tsx";

/** The four lists, in order, with their names. */
export const LISTS = [
  ["send", "To send"],
  ["update", "To update"],
  ["remove", "To remove"],
  ["writeBack", "To write back"],
] as const;

/** One of the four lists. */
export type ListId = (typeof LISTS)[number][0];

/** What the next Sync would do, from the album's marks: such as "3 to send · 1 to remove". */
export const summaryOf = (pictures: readonly Picture[]): string => {
  const n = { new: 0, changed: 0, leaving: 0 };
  for (const p of pictures) if (p.mark) n[p.mark] += 1;
  const parts = [
    n.new ? `${n.new} to send` : "",
    n.changed ? `${n.changed} to update` : "",
    n.leaving ? `${n.leaving} to remove` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Up to date";
};

/** A line's own key, the same in every preview. */
const keyOf = (l: SyncLine): string => l.file ?? l.name;

/** The picture a line is, by its local file or its cloud name. */
const pictureOf = (pictures: readonly Picture[], l: SyncLine): Picture | undefined =>
  pictures.find(
    (p) =>
      (l.file !== undefined && p.stack?.files.some((f) => f.file === l.file)) ||
      (l.file === undefined && p.cloud?.name === l.name),
  );

/** What a picture taken out of a Sync is kept as, so it still shows, unticked. */
interface Off {
  readonly line: SyncLine;
  readonly list: ListId;
  /** The files it is left out by: every local file of the picture. */
  readonly files: readonly string[];
}

/** One list: its tick for the whole list, then each picture with its own tick. */
const SyncList = (props: {
  readonly id: ListId;
  readonly title: string;
  readonly lines: readonly SyncLine[];
  readonly off: readonly Off[];
  readonly pictures: readonly Picture[];
  readonly onTick: (lines: readonly SyncLine[], on: boolean) => void;
}) => {
  const all = [...props.lines, ...props.off.map((o) => o.line)];
  const on = new Set(props.lines.map(keyOf));
  const whole = all.length > 0 && props.off.length === 0;
  return (
    <section className="sync-list" aria-label={props.title}>
      <header>
        <label>
          <input
            type="checkbox"
            checked={whole}
            disabled={!all.length || props.id === "writeBack"}
            onChange={(e) => props.onTick(all, e.target.checked)}
          />{" "}
          <strong>{props.title}</strong> <small>{props.lines.length}</small>
        </label>
      </header>
      {all.length ? (
        <ul>
          {all.map((l) => {
            const p = pictureOf(props.pictures, l);
            const thumb = p && pictureThumb(p);
            return (
              <li key={keyOf(l)}>
                <label>
                  <input
                    type="checkbox"
                    checked={on.has(keyOf(l))}
                    disabled={props.id === "writeBack"}
                    onChange={(e) => props.onTick([l], e.target.checked)}
                  />
                  {thumb ? (
                    <img src={thumb} alt="" loading="lazy" />
                  ) : (
                    <span className="no-thumb" />
                  )}
                  <span className="sync-name">
                    {l.name}
                    {l.was && <small> was {l.was}</small>}
                  </span>
                  <span className={`badge ${l.outcome}`}>{label(l.outcome)}</span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">Nothing.</p>
      )}
    </section>
  );
};

/** Each item's and gallery's part: its rule, and what stays here and why. */
const Part = ({ part }: { readonly part: AlbumSync["parts"][number] }) => (
  <section className="sync-part">
    {"makes" in part && part.makes && (
      <p className="callout">Its record doesn't exist yet: this Sync makes {part.makes}.</p>
    )}
    <p className="muted">
      From {part.folder}. Picked by {part.rule}.
    </p>
    {part.kind === "item" && part.blocked && (
      <p className="callout problem">
        {part.blocked === "release"
          ? "Nothing goes: someone named has no model release."
          : "Nothing goes: pictures lack facts the site needs."}
      </p>
    )}
    {part.kind === "item" && (
      <>
        <Listed
          title="No model release"
          items={Object.entries(part.unreleased).map(([f, xs]) => `${f}: names ${xs.join(", ")}`)}
          tone="problem"
        />
        <Listed
          title="Missing facts"
          items={Object.entries(part.gaps).map(([f, xs]) => `${f}: has no ${xs.join(", ")}`)}
          tone="warn"
        />
        <Listed title="New tags" items={part.newTags} />
        <Listed title="New gear for Toolkit" items={part.newGear} />
      </>
    )}
    <Listed title="Staying here" items={part.kept} />
  </section>
);

/** How the files' tags join the album's. */
type TagsMode = "add" | "keep" | "replace";

/** The Sync preview: four lists, the options, and the button that runs it. */
export const SyncDialog = (props: { readonly album: string; readonly onClose: () => void }) => {
  const { tell } = useShell();
  const refresh = useCloudRefresh();
  const media = useMedia();
  const pictures = media.data?.pictures ?? [];
  const [off, setOff] = useState<readonly Off[]>([]);
  const [tagsMode, setTagsMode] = useState<TagsMode>("add");
  const [allowGaps, setAllowGaps] = useState(false);
  const asked = useMemo(
    () => ({
      album: props.album,
      leave: off.filter((o) => o.list !== "remove").flatMap((o) => o.files),
      stay: off.filter((o) => o.list === "remove").map((o) => o.line.name),
      ...(tagsMode === "add" ? {} : { tagsMode }),
      ...(allowGaps ? { allowGaps } : {}),
    }),
    [props.album, off, tagsMode, allowGaps],
  );
  const plan = useQuery({
    queryKey: ["album-sync", asked],
    queryFn: ({ signal }) =>
      answer(api["album-sync"].preview.$post({ json: asked }, { init: { signal } })),
    // A fresh look each time: the folders may have changed.
    staleTime: 0,
    gcTime: 0,
    // While it looks again, the last look stays in sight, but can't be run.
    placeholderData: keepPreviousData,
  });
  const tick = (list: ListId) => (lines: readonly SyncLine[], on: boolean) =>
    setOff((was) => {
      const keys = new Set(lines.map(keyOf));
      const rest = was.filter((o) => !keys.has(keyOf(o.line)));
      if (on) return rest;
      return [
        ...rest,
        ...lines.map((line) => ({
          line,
          list,
          files: pictureOf(pictures, line)?.stack?.files.map((f) => f.file) ?? [line.file ?? ""],
        })),
      ];
    });
  const sync = plan.data?.sync;
  const total = sync ? sync.send.length + sync.update.length + sync.remove.length : 0;
  const blocked = sync?.parts.some((p) => p.kind === "item" && p.blocked) === true;
  return (
    <Dialog label="Sync" className="sync-dialog" onClose={props.onClose}>
      <header>
        <h2>Sync</h2>
        {plan.data && <Host dev={plan.data.dev} />}
      </header>
      <form className="cloud-form" aria-label="How it syncs" onSubmit={(e) => e.preventDefault()}>
        <label>
          Tags
          <select value={tagsMode} onChange={(e) => setTagsMode(e.target.value as TagsMode)}>
            <option value="add">Add the files' tags</option>
            <option value="keep">Keep the album's tags</option>
            <option value="replace">Use the files' tags only</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={allowGaps}
            onChange={(e) => setAllowGaps(e.target.checked)}
          />{" "}
          Send with missing facts
        </label>
      </form>
      {plan.isPending ? (
        <p className="muted">Working out what goes…</p>
      ) : plan.error ? (
        <p className="callout problem">{plan.error.message}</p>
      ) : (
        <div className="sync-body">
          {plan.data.sync.host && <p className="muted">To {plan.data.sync.host}.</p>}
          {plan.data.sync.offline.length > 0 && (
            <Listed
              title="Offline: their pictures neither go nor leave"
              items={plan.data.sync.offline}
              tone="warn"
            />
          )}
          {LISTS.map(([id, title]) => (
            <SyncList
              key={id}
              id={id}
              title={title}
              lines={plan.data.sync[id]}
              off={off.filter((o) => o.list === id)}
              pictures={pictures}
              onTick={tick(id)}
            />
          ))}
          {plan.data.sync.parts.map((p) => (
            <Part key={p.path} part={p} />
          ))}
          <Confirm
            kept={plan.data}
            label={
              total
                ? `Sync ${total} ${total === 1 ? "picture" : "pictures"}`
                : "Bring the record up to date"
            }
            disabled={blocked || plan.isPlaceholderData}
            onCancel={props.onClose}
            onDone={() => {
              refresh();
              tell({
                text: `Synced ${plan.data.title.slice("Sync ".length)}`,
                more: "Commit the changed records: the site shows them on its next deploy.",
              });
              props.onClose();
            }}
          />
        </div>
      )}
    </Dialog>
  );
};

/**
 * The album's Sync: the button, what it would do in one line, and its preview when opened.
 *
 * @param compact On the folded rail: the button alone, what it would do as its tooltip.
 */
export const SyncButton = (props: { readonly compact?: boolean }) => {
  const album = useAlbum();
  const media = useMedia();
  const [open, setOpen] = useState(false);
  if (!album.data || album.data.kind === "folder") return null;
  const folders = album.data.attached.length > 0;
  const line = folders ? summaryOf(media.data?.pictures ?? []) : "Add a folder to sync";
  return (
    <div className="sync-button">
      <button
        type="button"
        className="btn btn--primary btn--sm"
        disabled={!folders}
        title={props.compact ? line : undefined}
        onClick={() => setOpen(true)}
      >
        Sync
      </button>
      {!props.compact && <small className="muted">{line}</small>}
      {open && <SyncDialog album={album.data.id} onClose={() => setOpen(false)} />}
    </div>
  );
};
