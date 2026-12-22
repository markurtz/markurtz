// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album's own parts below its folders: Details (title, summary, cover, order and the album's
 * Include, edited in place from their current values and saved through a preview), Links (a client
 * gallery's), and Maintenance (Suggest places and times, Verify uploads, Repair site data), each
 * with a line saying what it does, and each looked at first and run as shown.
 *
 * @module
 */

import { hasCovers } from "@markurtz/media-contract/records";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { type Album, answer, api, type Picture, useMode } from "../api.ts";
import { label } from "../model.ts";
import { useFill } from "../places/index.tsx";
import { useShell } from "../shell/context.ts";
import { Section } from "../shared/Section.tsx";
import { useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { Listed, usePreview } from "../sync/jobs.tsx";
import { INCLUDE_WORDS, IncludeField, includeOf, includeText } from "./Include.tsx";

/** How a page can order an album's files, in words; by hand only with a list already set. */
export const ORDER_WORDS: Readonly<Record<string, string>> = {
  time: "By capture time",
  name: "By name",
  list: "By hand",
};

/**
 * A line of what Save changes, in Details' own words: "Summary: …" for the record's "moment: …",
 * "Order: By name" for "order by name". A line it doesn't know stays as it is.
 */
export const noteWords = (note: string): string => {
  const said = /^(title|moment|desc|excerpt): ([\s\S]*)$/.exec(note);
  if (said) return `${said[1] === "title" ? "Title" : "Summary"}: ${said[2]}`;
  const cover = /^cover (\d+)$/.exec(note);
  if (cover) return `Cover: File ${Number(cover[1])}`;
  const order = /^order by (\w+)$/.exec(note);
  if (order) return `Order: ${ORDER_WORDS[order[1] as string] ?? order[1]}`;
  if (note.startsWith("order ")) return `Order: ${ORDER_WORDS["list"]}`;
  if (note === "select: the default rule") return "Include: Site default";
  if (note.startsWith("select: "))
    return `Include: ${includeText(includeOf(note.slice("select: ".length)))}`;
  return note;
};

/** The fields Details shows and changes. */
type Key = "title" | "summary" | "cover" | "order" | "select";

/** The album's details as the form holds them: each a string, blank for none. */
export type DetailValues = Readonly<Record<Key, string>>;

/** A value as a field shows it. */
const text = (v: unknown): string =>
  typeof v === "string" || typeof v === "number" ? String(v) : "";

/** What a Save sends: the fields changed, the cover as its file number. */
export interface DetailChanges {
  title?: string;
  summary?: string;
  cover?: number;
  order?: string;
  select?: string;
}

/** What a Save sends: only the fields changed, the cover as its file number. */
export const changedOf = (was: DetailValues, now: DetailValues): DetailChanges => {
  const set: DetailChanges = {};
  for (const k of Object.keys(now) as Key[]) {
    const v = now[k].trim();
    if (v === was[k].trim()) continue;
    if (k === "cover") set.cover = Number(v);
    // No rule of its own: back to the site's default.
    else if (k === "select" && !v) set.select = "default";
    else set[k] = v;
  }
  return set;
};

/** The picture an album's cover is, by its file number on the site. */
export const coverPicture = (
  pictures: readonly Picture[],
  album: string,
  cover: string,
): Picture | undefined =>
  cover
    ? pictures.find((p) => p.cloud?.ref.album === album && p.cloud.ref.entry === cover)
    : undefined;

/** The first cover the page document names in its `top`, if it names one. */
const firstCover = (facts: Readonly<Record<string, unknown>> | undefined): unknown =>
  (facts?.["top"] as { covers?: readonly unknown[] } | undefined)?.covers?.[0];

/** The cover as Details names it: its file's name, else its number. */
const coverName = (pictures: readonly Picture[], album: string, cover: string): string =>
  coverPicture(pictures, album, cover)?.cloud?.name ?? (cover ? `File ${cover}` : "");

/** A detail as a line of the list: its name and its value. */
const Line = (props: { readonly name: string; readonly children: ReactNode }) => (
  <div>
    <dt>{props.name}</dt>
    <dd className="truncate">{props.children}</dd>
  </div>
);

/** An album's details: what it holds now, and Edit, which fills a form with the same values. */
export const Details = ({ album }: { readonly album: Album }) => {
  const { tell } = useShell();
  const id = useId();
  const media = useMedia();
  const [selected] = useStore((s) => s.selected);
  const item = useQuery({
    queryKey: ["item", album.id],
    queryFn: () => answer(api.item.$get({ query: { path: album.id } })),
  });
  const job = usePreview(tell);
  const view = item.data?.item;
  const pictures = media.data?.pictures ?? [];
  const now: DetailValues = {
    title: album.title,
    summary: view?.summary ? text(view.facts[view.summary]) : "",
    cover: text(firstCover(view?.facts) ?? album.cover?.entry),
    order: text(view?.order) || "time",
    select: album.select ?? "",
  };
  const [form, setForm] = useState<DetailValues>();
  const editing = form !== undefined;
  const set = (k: Key, v: string): void => setForm((was) => ({ ...(was ?? now), [k]: v }));
  const changed = form ? changedOf(now, form) : {};
  // A title is needed, and a summary once it has one: Save waits until they're written.
  const blank =
    form !== undefined && (!form.title.trim() || (!!now.summary.trim() && !form.summary.trim()));
  // Set as cover takes the one picture selected, when the site has it in this album.
  const [one] = selected.size === 1 ? [...selected] : [];
  const pick = pictures.find((p) => p.id === one);
  // A record's file number; anything else (a gallery's photo id) can't be its cover.
  const pickEntry =
    pick?.cloud?.ref.album === album.id && /^\d+$/.test(pick.cloud.ref.entry)
      ? pick.cloud.ref.entry
      : undefined;
  const orders = Object.keys(ORDER_WORDS).filter((o) => o !== "list" || now.order === "list");
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    job.ask(async () => {
      const kept = await answer(api.albums.details.$post({ json: { id: album.id, set: changed } }));
      return {
        kept,
        body: <Listed title="Changes on the site" items={kept.changed.notes.map(noteWords)} />,
        label: "Save",
        done: `Saved ${album.title}`,
        after: () => setForm(undefined),
      };
    });
  };
  return (
    <Section
      id="album.details"
      title="Details"
      actions={
        editing ? undefined : (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            disabled={!view}
            onClick={() => setForm(now)}
          >
            Edit
          </button>
        )
      }
    >
      {item.error && <p className="callout problem">{item.error.message}</p>}
      {!editing && (
        <dl className="details">
          <Line name="Title">{now.title}</Line>
          {view?.summary && <Line name="Summary">{now.summary || "None yet"}</Line>}
          {hasCovers(album.id) && (
            <Line name="Cover">
              {coverName(pictures, album.id, now.cover) || "The first picture"}
            </Line>
          )}
          <Line name="Order">{ORDER_WORDS[now.order] ?? now.order}</Line>
          <Line name="Include">
            {now.select
              ? includeText(includeOf(now.select))
              : album.siteRule
                ? INCLUDE_WORDS.default[0]
                : INCLUDE_WORDS.every[0]}
          </Line>
        </dl>
      )}
      {form && (
        <form className="details-form" aria-label="Details" onSubmit={submit}>
          <div className="field">
            <label className="field-label" htmlFor={`${id}-title`}>
              Title
            </label>
            <input
              id={`${id}-title`}
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
            />
          </div>
          {view?.summary && (
            <div className="field">
              <label className="field-label" htmlFor={`${id}-summary`}>
                Summary
              </label>
              <textarea
                id={`${id}-summary`}
                rows={2}
                aria-describedby={`${id}-summary-help`}
                value={form.summary}
                onChange={(e) => set("summary", e.target.value)}
              />
              <small id={`${id}-summary-help`} className="field-help">
                The album's one-sentence description on the site.
              </small>
            </div>
          )}
          {hasCovers(album.id) && (
            <div className="field">
              <span className="field-label" id={`${id}-cover`}>
                Cover
              </span>
              <div className="cover-pick">
                <span className="truncate" aria-labelledby={`${id}-cover`}>
                  {coverName(pictures, album.id, form.cover) || "The first picture"}
                </span>
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={pickEntry === undefined || pickEntry === form.cover}
                  aria-describedby={`${id}-cover-help`}
                  onClick={() => set("cover", pickEntry as string)}
                >
                  Set as cover
                </button>
              </div>
              <small id={`${id}-cover-help`} className="field-help">
                Select one picture that is on the site, then Set as cover.
              </small>
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor={`${id}-order`}>
              Order
            </label>
            <select
              id={`${id}-order`}
              aria-describedby={`${id}-order-help`}
              value={form.order}
              onChange={(e) => set("order", e.target.value)}
            >
              {orders.map((o) => (
                <option key={o} value={o}>
                  {ORDER_WORDS[o]}
                </option>
              ))}
            </select>
            <small id={`${id}-order-help`} className="field-help">
              How the album's page orders its pictures.
            </small>
          </div>
          <IncludeField
            rule={form.select || undefined}
            album={false}
            siteRule={album.siteRule}
            help="Which files of the album's folders are part of it, unless a folder sets its own."
            onChange={(rule) => set("select", rule ?? "")}
          />
          <div className="form-actions">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setForm(undefined);
                job.cancel();
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--primary btn--sm"
              disabled={job.busy || !Object.keys(changed).length || blank}
            >
              Save…
            </button>
          </div>
          <small className="field-help">Save previews the site changes first.</small>
        </form>
      )}
      {job.view}
    </Section>
  );
};

/** A client gallery's links: each with its state, a new one, and revoking. */
export const Links = ({ album }: { readonly album: Album }) => {
  const { tell } = useShell();
  const path = album.id;
  // Keyed by host too, so one host's signed links never show while the other's are read.
  const dev = useMode().data?.dev === true;
  const links = useQuery({
    queryKey: ["links", path, dev],
    queryFn: () => answer(api.links.$get({ query: { path } })),
  });
  const [download, setDownload] = useState(false);
  const [days, setDays] = useState("");
  const [note, setNote] = useState("");
  const job = usePreview(tell);
  const make = (e: FormEvent): void => {
    e.preventDefault();
    job.ask(async () => {
      const kept = await answer(
        api.links.new.$post({
          json: {
            path,
            download,
            ...(days ? { days: Number(days) } : {}),
            ...(note ? { note } : {}),
          },
        }),
      );
      return {
        kept,
        body: (
          <p>
            A link that{" "}
            {download ? "lets the client download the originals" : "shows the photos only"}
            {days ? `, for ${days} days` : ", with no end"}.
          </p>
        ),
        label: "Make the link",
        done: "Link made: copy it from the list",
      };
    });
  };
  return (
    <Section id="album.links" title="Links" summary={links.data?.length}>
      {links.error ? (
        <p className="callout problem">{links.error.message}</p>
      ) : links.data?.length ? (
        <ul className="cloud-rows">
          {links.data.map((l) => (
            <li key={l.id}>
              <span className={`chip ${l.state}`}>{label(l.state)}</span>
              <span>
                {l.note ?? l.id}
                <small className="muted">
                  {" "}
                  made {l.made.slice(0, 10)}
                  {l.download ? ", downloads" : ""}
                  {l.shares.length ? `, ${l.shares.length} shared` : ""}
                </small>
              </span>
              {l.url && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => void navigator.clipboard.writeText(l.url as string)}
                >
                  Copy
                </button>
              )}
              {l.state === "live" && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() =>
                    job.ask(async () => ({
                      kept: await answer(api.links.revoke.$post({ json: { path, id: l.id } })),
                      body: <p>The link and every share it made stop working within a minute.</p>,
                      label: "Revoke",
                      danger: true,
                      done: "Link revoked",
                    }))
                  }
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{links.isPending ? "Loading links…" : "No links yet."}</p>
      )}
      <form className="cloud-form" aria-label="New link" onSubmit={make}>
        <label>
          <input
            type="checkbox"
            checked={download}
            onChange={(e) => setDownload(e.target.checked)}
          />{" "}
          Downloads
        </label>
        <label>
          Days
          <input
            type="number"
            min="1"
            value={days}
            placeholder="No end"
            onChange={(e) => setDays(e.target.value)}
          />
        </label>
        <label>
          Note
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Who it's for"
          />
        </label>
        <button type="submit" className="btn btn--sm" disabled={job.busy}>
          New link
        </button>
      </form>
      {job.view}
    </Section>
  );
};

/** One action of Maintenance: its button, and the line under it saying what it does. */
const Action = (props: {
  readonly name: string;
  readonly help: string;
  readonly busy?: string | undefined;
  readonly disabled?: boolean;
  readonly onRun: () => void;
}) => {
  const id = useId();
  return (
    <li className="maintenance-action">
      <button
        type="button"
        className="btn btn--sm"
        aria-describedby={id}
        disabled={props.disabled}
        onClick={props.onRun}
      >
        {props.busy ?? props.name}
      </button>
      <small id={id} className="field-help">
        {props.help}
      </small>
    </li>
  );
};

/** The album's maintenance: suggest places and times, verify its uploads, repair its site data. */
export const Maintenance = ({ album }: { readonly album: Album }) => {
  const { tell } = useShell();
  const job = usePreview(tell);
  const media = useMedia();
  const [fill, filling] = useFill();
  const pictures = media.data?.pictures ?? [];
  const path = album.id;
  return (
    <Section id="album.maintenance" title="Maintenance">
      <ul className="maintenance">
        <Action
          name="Suggest places and times"
          help="Suggests missing places and time zones from GPS, location history and nearby pictures. You review each one."
          busy={filling ? "Suggesting…" : undefined}
          disabled={filling || !pictures.some((p) => p.stack)}
          onRun={() => void fill("all", pictures)}
        />
        <Action
          name="Verify uploads"
          help="Checks this album's files are in storage, and lists missing and leftover files."
          disabled={job.busy}
          onRun={() =>
            job.ask(async () => {
              const kept = await answer(api.hosts.check.$post({ json: { path } }));
              const { missing, strays, unknown } = kept.check;
              const deletes = strays.length > 0 && !unknown;
              return {
                kept,
                body: (
                  <>
                    <p>
                      {missing.length
                        ? `${missing.length} ${missing.length === 1 ? "file is" : "files are"} missing on ${kept.check.host}.`
                        : "Every file is in storage."}
                    </p>
                    {unknown && <p className="callout warn">{unknown}</p>}
                    <Listed title="Leftover files" items={strays} tone="warn" />
                  </>
                ),
                ...(deletes
                  ? {
                      label: `Delete ${strays.length} leftover ${strays.length === 1 ? "file" : "files"}`,
                      danger: true,
                      done: "Leftover files deleted",
                    }
                  : {}),
              };
            })
          }
        />
        {album.kind !== "gallery" && (
          <Action
            name="Repair site data"
            help="Rebuilds missing previews, map pins and licenses in its site record."
            disabled={job.busy}
            onRun={() =>
              job.ask(async () => {
                const kept = await answer(api.hosts.fill.$post({ json: { path } }));
                const lines = kept.filled.items.flatMap((i) => i.added);
                return {
                  kept,
                  body: lines.length ? (
                    <Listed title="To add" items={lines} />
                  ) : (
                    <p>Its site data has every preview, map pin and license.</p>
                  ),
                  ...(lines.length ? { label: "Repair", done: "Site data fixed" } : {}),
                };
              })
            }
          />
        )}
      </ul>
      {job.view}
    </Section>
  );
};
