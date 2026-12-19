// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album's own parts below its folders: Details (title, one line, cover, order, the album's
 * rule), Links (a client gallery's), and Upkeep (Fill in for places and times, checking the host
 * and filling in its record), each looked at first and run as shown.
 *
 * @module
 */

import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { type Album, answer, api, useMode } from "../api.ts";
import { label } from "../model.ts";
import { useShell } from "../shell/context.ts";
import { Section } from "../shared/Section.tsx";
import { FillIn } from "../places/index.tsx";
import { Listed, usePreview } from "../sync/jobs.tsx";

/** The fields Details can change, in words: blank leaves one as it is. */
const FIELDS = [
  ["title", "Title"],
  ["summary", "One line"],
  ["cover", "Cover"],
  ["order", "Order"],
  ["select", "Pick files by"],
] as const;

/** A field of Details. */
type Field = (typeof FIELDS)[number][0];

/** A value as a field shows it. */
const text = (v: unknown): string =>
  typeof v === "string" || typeof v === "number" ? String(v) : "";

/** An album's details: what it holds now, and a form to change it, looked at first. */
export const Details = ({ album }: { readonly album: Album }) => {
  const { tell } = useShell();
  const item = useQuery({
    queryKey: ["item", album.id],
    queryFn: () => answer(api.item.$get({ query: { path: album.id } })),
  });
  const job = usePreview(tell);
  const [editing, setEditing] = useState(false);
  const [fields, setFields] = useState<Partial<Record<Field, string>>>({});
  const view = item.data?.item;
  const shown = FIELDS.filter(([k]) => k !== "summary" || view?.summary);
  const now: Record<Field, string> = {
    title: album.title,
    summary: view?.summary ? text(view.facts[view.summary]) : "",
    cover: text(view?.cover ?? album.cover?.entry),
    order: text(view?.order),
    select: album.select ?? "",
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const set: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(fields))
      if (v.trim()) set[k] = k === "cover" ? Number(v.trim()) : v.trim();
    job.ask(async () => {
      const kept = await answer(api.albums.details.$post({ json: { id: album.id, set } }));
      return {
        kept,
        body: <Listed title="Changes" items={kept.changed.notes} />,
        label: "Save",
        done: `Changed ${album.title}`,
        after: () => {
          setFields({});
          setEditing(false);
        },
      };
    });
  };
  return (
    <Section
      id="album.details"
      title="Details"
      actions={
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          aria-expanded={editing}
          onClick={() => setEditing((was) => !was)}
        >
          {editing ? "Done" : "Edit…"}
        </button>
      }
    >
      {item.error && <p className="callout problem">{item.error.message}</p>}
      {!editing && (
        <dl className="details">
          {shown
            .filter(([k]) => now[k])
            .map(([k, words]) => (
              <div key={k}>
                <dt>{words}</dt>
                <dd>{now[k]}</dd>
              </div>
            ))}
        </dl>
      )}
      {editing && (
        <form className="cloud-form cloud-edit" aria-label="Details" onSubmit={submit}>
          {shown.map(([k, words]) => (
            <label key={k}>
              {words}
              <input
                value={fields[k] ?? ""}
                placeholder={now[k]}
                inputMode={k === "cover" ? "numeric" : undefined}
                onChange={(e) => setFields((was) => ({ ...was, [k]: e.target.value }))}
              />
            </label>
          ))}
          <button
            type="submit"
            className="btn btn--sm"
            disabled={job.busy || !Object.values(fields).some((v) => v.trim())}
          >
            Look first
          </button>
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
        <p className="muted">{links.isPending ? "Reading links…" : "No links yet."}</p>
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

/** The album's upkeep: is every file on the host, and does its record have its previews. */
export const Upkeep = ({ album }: { readonly album: Album }) => {
  const { tell } = useShell();
  const job = usePreview(tell);
  const path = album.id;
  return (
    <Section id="album.upkeep" title="Upkeep">
      <div className="cloud-actions">
        <FillIn />
        <button
          type="button"
          className="btn btn--sm"
          disabled={job.busy}
          onClick={() =>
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
                        ? `${missing.length} files missing on ${kept.check.host}.`
                        : "Every file is on the host."}
                    </p>
                    {unknown && <p className="callout warn">{unknown}</p>}
                    <Listed title="Stray files" items={strays} tone="warn" />
                  </>
                ),
                ...(deletes
                  ? {
                      label: `Delete ${strays.length} strays`,
                      danger: true,
                      done: "Strays deleted",
                    }
                  : {}),
              };
            })
          }
        >
          Check the host
        </button>
        {album.kind !== "gallery" && (
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() =>
              job.ask(async () => {
                const kept = await answer(api.hosts.fill.$post({ json: { path } }));
                const lines = kept.filled.items.flatMap((i) => i.added);
                return {
                  kept,
                  body: lines.length ? (
                    <Listed title="Adds" items={lines} />
                  ) : (
                    <p>Its record has its previews, pins and licenses.</p>
                  ),
                  ...(lines.length ? { label: "Fill them in", done: "Record filled in" } : {}),
                };
              })
            }
          >
            Fill in the record
          </button>
        )}
      </div>
      {job.view}
    </Section>
  );
};
