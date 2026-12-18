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
import { useEffect, useMemo, useState } from "react";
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
const keyOf = (l: SyncLine): string => l.entry ?? l.file ?? l.name;

/** The picture a line is, by its cloud entry, its local file or its cloud name. */
const pictureOf = (pictures: readonly Picture[], l: SyncLine): Picture | undefined =>
  pictures.find(
    (p) =>
      (l.entry !== undefined && p.cloud?.ref.entry === l.entry) ||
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
  /** To write back's lines that go anyway, by entry: the rest are held back. */
  readonly sending?: readonly string[];
}) => {
  const all = [...props.lines, ...props.off.map((o) => o.line)];
  const on = new Set(props.sending ?? props.lines.map(keyOf));
  const whole = all.length > 0 && all.every((l) => on.has(keyOf(l)));
  return (
    <section className="sync-list" aria-label={props.title}>
      <header>
        <label>
          <input
            type="checkbox"
            checked={whole}
            disabled={!all.length}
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
                    {l.edits && <small> {l.edits.join("; ")}</small>}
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
    {"starts" in part && part.starts && (
      <p className="callout">
        First Sync of {part.path}:{" "}
        {part.starts === "live" ? "its pictures go live." : "its pictures start as drafts."}
      </p>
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
    {part.kind === "gallery" && part.noZip && (
      <p className="callout warn">
        This Sync leaves out some of the gallery's photos, so the client loses "Download all" until
        a Sync sends every photo.
      </p>
    )}
    <Listed title="Staying here" items={part.kept} />
  </section>
);

/** How long the ticks must rest before the Sync looks again. */
export const SETTLE_MS = 400;

/** A value once it has stopped changing for a moment; the first one at once. */
const useSettled = <T,>(value: T): T => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
};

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
  const [force, setForce] = useState(false);
  const [sendWaiting, setSendWaiting] = useState<readonly string[]>([]);
  const asked = useMemo(
    () => ({
      album: props.album,
      leave: off.filter((o) => o.list !== "remove").flatMap((o) => o.files),
      stay: off.filter((o) => o.list === "remove").map((o) => o.line.entry as string),
      ...(tagsMode === "add" ? {} : { tagsMode }),
      ...(allowGaps ? { allowGaps } : {}),
      ...(force ? { force } : {}),
      ...(sendWaiting.length ? { sendWaiting: [...sendWaiting] } : {}),
    }),
    [props.album, off, tagsMode, allowGaps, force, sendWaiting],
  );
  // Each look reads every file of the album, so it waits for the ticking to settle.
  const settled = useSettled(asked);
  const plan = useQuery({
    queryKey: ["album-sync", settled],
    queryFn: ({ signal }) =>
      answer(api["album-sync"].preview.$post({ json: settled }, { init: { signal } })),
    // A fresh look each time: the folders may have changed.
    staleTime: 0,
    gcTime: 0,
    // While it looks again, the last look stays in sight, but can't be run.
    placeholderData: keepPreviousData,
  });
  const tickWaiting = (lines: readonly SyncLine[], on: boolean) =>
    setSendWaiting((was) => {
      const these = lines.map((l) => l.entry as string);
      const rest = was.filter((e) => !these.includes(e));
      return on ? [...rest, ...these] : rest;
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
        <label>
          <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />{" "}
          Send every picture again
        </label>
        {force && (
          <p className="callout warn">
            Every picture goes through the checks again and takes the tag choice above, so one that
            is on the site now can be held back.
          </p>
        )}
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
          {plan.data.sync.writeBack.length > 0 && (
            <p className="callout warn">
              Cloud edits waiting: {plan.data.sync.writeBack.length}{" "}
              {plan.data.sync.writeBack.length === 1 ? "picture has" : "pictures have"} edits made
              in the cloud that aren't in the files yet, so this Sync holds them back. Write the
              edits back first (they're in Changes), or tick a picture under To write back to send
              its files as they are, which undoes its cloud edit.
            </p>
          )}
          {LISTS.map(([id, title]) =>
            id === "writeBack" ? (
              <SyncList
                key={id}
                id={id}
                title={title}
                lines={plan.data.sync.writeBack}
                off={[]}
                pictures={pictures}
                sending={sendWaiting}
                onTick={tickWaiting}
              />
            ) : (
              <SyncList
                key={id}
                id={id}
                title={title}
                lines={plan.data.sync[id]}
                off={off.filter((o) => o.list === id)}
                pictures={pictures}
                onTick={tick(id)}
              />
            ),
          )}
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
            disabled={blocked || plan.isPlaceholderData || settled !== asked}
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
  if (!album.data) return null;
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
