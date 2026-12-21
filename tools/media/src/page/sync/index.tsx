// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album's one Sync button, saying what it sends, and its preview: four lists
 * (To send, To update, To remove, To write back), each ticked whole or picture by picture. Taking
 * a picture out looks again without it, so the button always runs exactly the preview shown.
 *
 * @module
 */

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  type AlbumId,
  type AlbumSync,
  answer,
  api,
  type Picture,
  type SyncLine,
  useReread,
} from "../api.ts";
import { kindOf, syncOf } from "../filters/states.ts";
import { label } from "../model.ts";
import { useShell } from "../shell/context.ts";
import { Dialog } from "../shared/Dialog.tsx";
import { pictureThumb } from "../shared/Tile.tsx";
import { IconButton } from "../shared/Tip.tsx";
import { useAlbum, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { usePageEdits } from "../views/page/state.ts";
import { Confirm, Host, Listed } from "./jobs.tsx";

/** The four lists, in order, with their names. */
export const LISTS = [
  ["send", "To send"],
  ["update", "To update"],
  ["remove", "To remove"],
  ["writeBack", "To write back"],
] as const;

/** One of the four lists. */
export type ListId = (typeof LISTS)[number][0];

/** What the next Sync does to an album's pictures, by state, and what it holds back. */
export interface NextSync {
  readonly new: number;
  readonly edited: number;
  readonly removing: number;
  readonly blocked: number;
  /** Why pictures are blocked, the most common first, each once. */
  readonly why: readonly string[];
}

/** A reason a picture is blocked, as the Sync button says it: a release, whoever it names. */
const reasonOf = (why: string): string => (why.startsWith("no release for") ? "no release" : why);

/** What the next Sync does to the album's pictures, from their states. */
export const nextSync = (
  pictures: readonly Picture[],
  album: AlbumId | undefined,
  checked = true,
): NextSync => {
  const n = { new: 0, edited: 0, removing: 0, blocked: 0 };
  const why = new Map<string, number>();
  for (const p of pictures) {
    const sync = syncOf(p, album, checked);
    const kind = kindOf(p, album);
    if (sync === "pending" && kind) n[kind] += 1;
    if (sync === "blocked") n.blocked += 1;
    if (sync === "blocked")
      for (const w of new Set(
        (p.stack?.standings.find((s) => s.to === album)?.why ?? []).map(reasonOf),
      ))
        why.set(w, (why.get(w) ?? 0) + 1);
  }
  return {
    ...n,
    why: [...why].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([w]) => w),
  };
};

/** How many changes the next Sync sends. */
export const changesOf = (n: NextSync): number => n.new + n.edited + n.removing;

/** Page edits in words: "1 page edit", "6 page edits". */
const pageEditsText = (n: number): string => `${n} page ${n === 1 ? "edit" : "edits"}`;

/**
 * The Sync button's own words: "Sync 14 changes", "Sync 6 page edits" when only the page waits,
 * or Up to date with nothing to send.
 */
export const buttonText = (n: NextSync, page = 0): string => {
  const total = changesOf(n);
  if (total) return `Sync ${total.toLocaleString("en-US")} ${total === 1 ? "change" : "changes"}`;
  return page ? `Sync ${pageEditsText(page)}` : "Up to date";
};

/** The line under the button: "9 new · 4 edited · 1 removing · 6 page edits". */
export const breakdownOf = (n: NextSync, page = 0): string =>
  [
    n.new ? `${n.new} new` : "",
    n.edited ? `${n.edited} edited` : "",
    n.removing ? `${n.removing} removing` : "",
    page ? pageEditsText(page) : "",
  ]
    .filter(Boolean)
    .join(" · ");

/** What is held back, in words: "36 blocked: no alt text, no place". Two reasons at most. */
export const heldText = (n: NextSync): string => {
  if (!n.blocked) return "";
  const why = n.why.slice(0, 2).join(", ") + (n.why.length > 2 ? ", and more" : "");
  return `${n.blocked} blocked${why ? `: ${why}` : ""}`;
};

/**
 * What a line's outcome is called, in the words of a picture's state: copies sent again for new
 * pixels or new words are both Edited.
 */
export const outcomeWords = (outcome: string): string =>
  outcome === "re-edited" || outcome === "repaired" ? "Edited" : label(outcome);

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
  /** Lines ticked back in, shown ticked until the next look has them. */
  readonly back?: readonly SyncLine[];
  /** Where a line first showed, so a tick never moves it. */
  readonly rank: (line: SyncLine) => number;
}) => {
  // A tick shows at once: a line taken out shows unticked, one put back ticked, before the
  // next look comes back; each line shows once.
  const out = new Set(props.off.map((o) => keyOf(o.line)));
  const listed = props.lines.filter((l) => !out.has(keyOf(l)));
  const seen = new Set(listed.map(keyOf));
  const going = [
    ...listed.filter((l) => !l.held),
    ...(props.back ?? []).filter((l) => !seen.has(keyOf(l))),
  ];
  const held = listed.filter((l) => l.held);
  const all = [...going, ...props.off.map((o) => o.line)].toSorted(
    (a, b) => props.rank(a) - props.rank(b),
  );
  const on = new Set(props.sending ?? going.map(keyOf));
  const whole = all.length > 0 && all.every((l) => on.has(keyOf(l)));
  /** One picture's line: its tick, thumbnail, name with what to know, and outcome. */
  const row = (l: SyncLine) => {
    const p = pictureOf(props.pictures, l);
    const thumb = p && pictureThumb(p);
    return (
      <li key={keyOf(l)}>
        <label>
          <input
            type="checkbox"
            checked={!l.held && on.has(keyOf(l))}
            disabled={l.held !== undefined}
            onChange={(e) => props.onTick([l], e.target.checked)}
          />
          {thumb ? <img src={thumb} alt="" loading="lazy" /> : <span className="no-thumb" />}
          <span className="sync-name">
            {l.name}
            {l.was && <small> was {l.was}</small>}
            {l.live && <small> Held back before, now going live</small>}
            {l.held && <small className="sync-held"> Blocked: {l.held.join(", ")}</small>}
            {l.edits && <small> {l.edits.join("; ")}</small>}
          </span>
          <span className={`badge ${l.outcome}`}>{outcomeWords(l.outcome)}</span>
        </label>
      </li>
    );
  };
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
          <strong>{props.title}</strong> <small>{going.length}</small>
        </label>
      </header>
      {all.length ? <ul>{all.map(row)}</ul> : !held.length && <p className="muted">Nothing.</p>}
      {held.length > 0 && (
        // What can't go folds away, so a long list of it never pushes the rest out of sight.
        <details className="sync-held-list">
          <summary>{held.length} blocked</summary>
          <ul>{held.map(row)}</ul>
        </details>
      )}
    </section>
  );
};

/** Each item's and gallery's part: its rule, and what stays here and why. */
/**
 * The page's part of a Sync: the edits it writes into the page document, or, loudly, why it can't
 * and what that leaves; and what the page names that this Sync takes away.
 */
const PagePart = ({ page }: { readonly page: NonNullable<AlbumSync["page"]> }) => (
  <section className="sync-page" aria-label="Page">
    <h3>Page</h3>
    {page.refused ? (
      <p className="callout problem">
        {pageEditsText(page.edits.length)} can't be written: {page.refused}. They keep waiting, and
        the rest of this Sync goes without them. Fix them in the Page view.
      </p>
    ) : (
      <Listed
        title={`${pageEditsText(page.edits.length)} written into ${page.file}`}
        // A step of a few edits shares one title: it is listed once.
        items={[...new Set(page.edits)]}
      />
    )}
    <Listed
      title="The page names pictures this Sync takes away. Untick them under To remove, or move or delete what names them in the Page view."
      items={page.leaving ?? []}
      tone="problem"
    />
  </section>
);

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
  const refresh = useReread("cloud");
  const media = useMedia();
  const pictures = media.data?.pictures ?? [];
  const [off, setOff] = useState<readonly Off[]>([]);
  /** Lines ticked back in, by list, shown ticked until the next look has them. */
  const [back, setBack] = useState<readonly Off[]>([]);
  /** Where each line first showed, so ticking one never moves it. */
  const [order, setOrder] = useState<ReadonlyMap<string, number>>(new Map());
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
    // An album that couldn't be checked has nothing to look at.
    enabled: media.data?.unchecked === undefined,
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
  const tick = (list: ListId) => (lines: readonly SyncLine[], on: boolean) => {
    const these = new Set(lines.map(keyOf));
    const without = (was: readonly Off[]): Off[] => was.filter((o) => !these.has(keyOf(o.line)));
    setBack((was) => [...without(was), ...(on ? off.filter((o) => these.has(keyOf(o.line))) : [])]);
    setOff((was) => {
      const rest = without(was);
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
  };
  const sync = plan.data?.sync;
  const fresh = (
    sync ? [...sync.send, ...sync.update, ...sync.remove, ...sync.writeBack].map(keyOf) : []
  ).filter((k) => !order.has(k));
  if (fresh.length)
    setOrder(new Map([...order, ...fresh.map((k, i) => [k, order.size + i] as const)]));
  // Every line shown has been seen, so each has its place.
  const rank = (l: SyncLine): number => order.get(keyOf(l)) as number;
  // A look that has come back has every line ticked back in.
  const looked = !plan.isPlaceholderData && settled === asked;
  if (looked && back.length) setBack([]);
  const total = sync
    ? [...sync.send, ...sync.update].filter((l) => !l.held).length + sync.remove.length
    : 0;
  const blocked = sync?.parts.some((p) => p.kind === "item" && p.blocked) === true;
  // A page that names a picture this Sync takes away would stop the site's build.
  const pageLeaving = (sync?.page?.leaving?.length ?? 0) > 0;
  const pageWrites = sync?.page && !sync.page.refused && !pageLeaving ? sync.page.edits.length : 0;
  // Unchecked, nothing can go: no choices, and why in the album's own words.
  const unchecked = media.data?.unchecked;
  if (unchecked)
    return (
      <Dialog label="Sync" className="sync-dialog" onClose={props.onClose}>
        <header>
          <h2>Sync</h2>
        </header>
        <p className="callout problem">
          {unchecked.noRecord
            ? "This album has no site record yet. Create it with New in the album list."
            : `Couldn't check this album: ${unchecked.reason}.`}
        </p>
        <div className="form-actions">
          <button type="button" className="btn btn--sm" onClick={props.onClose}>
            Close
          </button>
        </div>
      </Dialog>
    );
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
              title="Drive not connected: its pictures stay as they are"
              items={plan.data.sync.offline}
              tone="warn"
            />
          )}
          {plan.data.sync.writeBack.length > 0 && (
            <p className="callout warn">
              Site edits not in files: {plan.data.sync.writeBack.length}{" "}
              {plan.data.sync.writeBack.length === 1 ? "picture has" : "pictures have"} edits made
              on the site that aren't in the files yet, so this Sync holds them back. Copy site
              edits to files first, or tick a picture under To write back to send its files as they
              are, which undoes its site edit.
            </p>
          )}
          {plan.data.sync.page && <PagePart page={plan.data.sync.page} />}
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
                rank={rank}
                onTick={tickWaiting}
              />
            ) : (
              <SyncList
                key={id}
                id={id}
                title={title}
                lines={plan.data.sync[id]}
                off={off.filter((o) => o.list === id)}
                back={back.filter((o) => o.list === id).map((o) => o.line)}
                rank={rank}
                pictures={pictures}
                onTick={tick(id)}
              />
            ),
          )}
          {plan.data.sync.parts.map((p) => (
            <Part key={p.path} part={p} />
          ))}
          <div className="sync-foot">
            {!looked && <output className="muted">Looking again…</output>}
            <Confirm
              kept={plan.data}
              label={
                total
                  ? `Sync ${total} ${total === 1 ? "picture" : "pictures"}`
                  : pageWrites
                    ? `Write ${pageEditsText(pageWrites)}`
                    : "Bring the record up to date"
              }
              disabled={blocked || pageLeaving || !looked}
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
        </div>
      )}
    </Dialog>
  );
};

/**
 * The album's Sync: the button with what it sends on it, what that is under it, what is held back
 * as a link that shows those pictures, and its preview when pressed. Nothing is sent before the
 * preview is confirmed.
 *
 * @param compact On the folded rail: the button alone, what it would do as its tip.
 */
export const SyncButton = (props: { readonly compact?: boolean }) => {
  const album = useAlbum();
  const media = useMedia();
  const [albumId] = useStore((s) => s.album);
  const [, store] = useStore((s) => s.filter);
  const [open, setOpen] = useState(false);
  const pageEdits = usePageEdits(albumId);
  // An album that couldn't be checked has no counts: its preview, and the note above the
  // pictures, say why.
  const checked = media.data?.unchecked === undefined;
  const next = useMemo(
    () => nextSync(media.data?.pictures ?? [], albumId, checked),
    [media.data, albumId, checked],
  );
  if (!album.data) return null;
  // Page edits go with a Sync too, with a folder attached or without.
  const folders = album.data.attached.length > 0 || pageEdits > 0;
  const total = changesOf(next) + pageEdits;
  // An item nothing was sent for yet has a record to make, whatever its pictures.
  const first = album.data.empty === true;
  const ready = folders && media.data !== undefined;
  const text =
    !folders || !media.data || !checked || (first && !total) ? "Sync" : buttonText(next, pageEdits);
  const line = !folders
    ? "Add a folder to sync its pictures."
    : !media.data
      ? "Loading album…"
      : !checked
        ? "Couldn't check this album. See the preview."
        : total
          ? `${breakdownOf(next, pageEdits)}. Shows a preview first.`
          : first
            ? "The first Sync creates its site record. Shows a preview first."
            : "Nothing to sync.";
  const held = heldText(next);
  if (props.compact)
    return (
      <div className="sync-button">
        <IconButton
          label={`${text}. ${line}`}
          className="btn btn--primary btn--sm btn--icon"
          disabled={!ready || !(total || first || !checked)}
          onClick={() => setOpen(true)}
        >
          <span aria-hidden="true">⇅</span>
        </IconButton>
        {open && <SyncDialog album={album.data.id} onClose={() => setOpen(false)} />}
      </div>
    );
  return (
    <div className="sync-button">
      <button
        type="button"
        className="btn btn--primary"
        disabled={!ready || !(total || first || !checked)}
        onClick={() => setOpen(true)}
      >
        {text}
      </button>
      <small className="muted">{line}</small>
      {held && (
        <button
          type="button"
          className="link held"
          onClick={() => store.setFilter({ values: { sync: ["blocked"] } })}
        >
          {held}
        </button>
      )}
      {open && <SyncDialog album={album.data.id} onClose={() => setOpen(false)} />}
    </div>
  );
};
