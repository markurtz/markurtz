// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The cloud: sending a folder to where it goes, an item's page (its files, history, live or
 * draft, removing files, deleting it), a client gallery's links, and the hosts' upkeep. Every job
 * is previewed first; its button runs exactly what the preview showed.
 *
 * @module
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import type { SyncView } from "../app/cloud.ts";
import { answer, api } from "./api.ts";
import "./cloud.css";
import { label } from "./model.ts";
import { Drawer, type Toast } from "./Overlays.tsx";

/** Says how a job went, in a toast. */
type Tell = (toast: Omit<Toast, "id">) => void;

/** A preview the server keeps: its id and title. */
interface Kept {
  readonly id: string;
  readonly title: string;
}

/** Runs a kept preview; a whole item's deletion needs its page path typed. */
const runKept = (id: string, typed?: string) =>
  answer(api.cloud[":id"].run.$post({ param: { id }, json: typed === undefined ? {} : { typed } }));

/** Keeps the page current after a cloud job: items, statuses, links. */
const useRefresh = () => {
  const queries = useQueryClient();
  return (): void => {
    for (const key of ["items", "item", "links", "awaiting", "folder"])
      void queries.invalidateQueries({ queryKey: [key] });
  };
};

/** Counts as chips: "2 new", "1 changed". */
const Counts = ({ counts }: { readonly counts: Readonly<Record<string, number | undefined>> }) => (
  <ul className="chips">
    {Object.entries(counts).map(([outcome, n]) => (
      <li key={outcome} className="chip">
        {n} {outcome}
      </li>
    ))}
  </ul>
);

/** A list under a heading, or nothing when empty. */
const Listed = (props: {
  readonly title: string;
  readonly items: readonly string[];
  readonly tone?: "warn" | "problem";
}) =>
  props.items.length ? (
    <div className={`callout${props.tone ? ` ${props.tone}` : ""}`}>
      <strong>{props.title}</strong>
      <ul>
        {props.items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  ) : null;

/** What each named file lacks, as lines. */
const byFile = (lists: Readonly<Record<string, readonly string[]>>, what: string): string[] =>
  Object.entries(lists).map(([file, xs]) => `${file}: ${what} ${xs.join(", ")}`);

/**
 * The foot of a preview: a problem if the run failed, the confirming field for a deletion, and the
 * button that runs it.
 */
const Confirm = (props: {
  readonly kept: Kept;
  readonly label: string;
  readonly danger?: boolean;
  /** The page path to type before a whole item is deleted. */
  readonly typed?: string;
  readonly disabled?: boolean;
  readonly onCancel: () => void;
  readonly onDone: (done: unknown) => void;
}) => {
  const [text, setText] = useState("");
  const run = useMutation({
    mutationFn: () => runKept(props.kept.id, props.typed === undefined ? undefined : text),
    onSuccess: ({ done }) => props.onDone(done),
  });
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    run.mutate();
  };
  return (
    <form onSubmit={submit}>
      {props.typed !== undefined && (
        <label className="confirm-typed">
          Type <code>{props.typed}</code> to delete it for good
          <input value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        </label>
      )}
      {run.error && <p className="callout problem">{run.error.message}</p>}
      <div className="form-actions">
        <button type="button" className="btn btn--ghost btn--sm" onClick={props.onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          className={`btn btn--sm ${props.danger ? "btn--danger" : "btn--primary"}`}
          disabled={
            run.isPending ||
            props.disabled === true ||
            (props.typed !== undefined && text !== props.typed)
          }
        >
          {run.isPending ? "Working…" : props.label}
        </button>
      </div>
    </form>
  );
};

/** One item's or gallery's part of a send. */
const SendPart = ({ part }: { readonly part: SyncView["items"][number] }) => (
  <section className="panel cloud-part">
    <header>
      <h3>{part.path}</h3>
      <span className="muted">{part.kind === "gallery" ? "Client gallery" : "Item"}</span>
    </header>
    {"makes" in part && part.makes && (
      <p className="callout">There is no item for these files yet: sending makes {part.makes}.</p>
    )}
    <p className="muted">
      From {part.folder}. Selected by {part.rule}.
    </p>
    <Counts counts={part.counts} />
    {part.steps.length > 0 && (
      <table className="cloud-steps">
        <tbody>
          {part.steps.map((s) => (
            <tr key={`${s.outcome} ${s.name}`}>
              <td>
                <span className={`badge ${s.outcome}`}>{label(s.outcome)}</span>
              </td>
              <td>{"n" in s ? s.n : ""}</td>
              <td>
                {s.name}
                {s.was && <small> was {s.was}</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    )}
    {part.kind === "item" ? (
      <>
        {part.blocked && (
          <p className="callout problem">
            {part.blocked === "release"
              ? "Nothing goes: someone named has no model release."
              : "Nothing goes: files lack facts the site needs."}
          </p>
        )}
        <Listed title="No model release" items={byFile(part.unreleased, "names")} tone="problem" />
        <Listed title="Missing facts" items={byFile(part.gaps, "has no")} tone="warn" />
        <Listed title="Staying here" items={part.kept} />
        <Listed title="New tags" items={part.newTags} />
        <Listed title="New gear for Toolkit" items={part.newGear} />
      </>
    ) : (
      <Listed title="Staying here" items={part.kept} />
    )}
  </section>
);

/** Sends a folder: the preview of every item and gallery it goes to, then Send. */
export const SendDrawer = (props: {
  readonly folder: string;
  readonly onClose: () => void;
  readonly onTell: Tell;
}) => {
  const refresh = useRefresh();
  const plan = useQuery({
    queryKey: ["send", props.folder],
    queryFn: () => answer(api.sync.preview.$post({ json: { paths: [props.folder] } })),
    // A fresh preview each time it opens: the folder may have changed.
    staleTime: 0,
    gcTime: 0,
  });
  const files = plan.data?.plan.items.reduce(
    (n, p) => n + (p.counts.new ?? 0) + (p.counts["re-edited"] ?? 0) + (p.counts.repaired ?? 0),
    0,
  );
  const blocked = plan.data?.plan.items.every((p) => p.kind === "item" && p.blocked);
  return (
    <Drawer label="Send to the cloud" onClose={props.onClose}>
      {plan.isPending ? (
        <p className="muted">Working out what goes…</p>
      ) : plan.error ? (
        <p className="callout problem">{plan.error.message}</p>
      ) : (
        <div className="cloud-body">
          <p className="muted">To {plan.data.plan.host}.</p>
          {plan.data.plan.items.map((p) => (
            <SendPart key={p.path} part={p} />
          ))}
          <Confirm
            kept={plan.data}
            label={
              files ? `Send ${files} ${files === 1 ? "file" : "files"}` : "Bring records up to date"
            }
            disabled={blocked === true}
            onCancel={props.onClose}
            onDone={() => {
              refresh();
              props.onTell({
                text: `Sent ${props.folder.slice(props.folder.lastIndexOf("/") + 1)}`,
                more: "Commit the changed records: the site shows them on its next deploy.",
              });
              props.onClose();
            }}
          />
        </div>
      )}
    </Drawer>
  );
};

/** A previewed job in a drawer: its title, what the preview found, and the button. */
const Previewed = (props: {
  readonly kept: Kept;
  readonly children: ReactNode;
  readonly label: string;
  readonly danger?: boolean;
  readonly typed?: string;
  readonly onCancel: () => void;
  readonly onDone: (done: unknown) => void;
}) => (
  <section className="panel cloud-part" aria-label={props.kept.title}>
    <header>
      <h3>{props.kept.title}</h3>
    </header>
    {props.children}
    <Confirm
      kept={props.kept}
      label={props.label}
      {...(props.danger ? { danger: true } : {})}
      {...(props.typed === undefined ? {} : { typed: props.typed })}
      onCancel={props.onCancel}
      onDone={props.onDone}
    />
  </section>
);

/** A job's preview as a drawer shows it. */
interface Shown {
  readonly kept: Kept;
  readonly body: ReactNode;
  readonly label: string;
  readonly danger?: boolean;
  readonly typed?: string;
  readonly done: string;
}

/** Asks for a preview, and shows it until it runs or is put away. */
const usePreview = (onTell: Tell) => {
  const refresh = useRefresh();
  const [shown, setShown] = useState<Shown>();
  const ask = useMutation({
    mutationFn: (make: () => Promise<Shown>) => make(),
    onSuccess: setShown,
  });
  const view = shown ? (
    <Previewed
      kept={shown.kept}
      label={shown.label}
      {...(shown.danger ? { danger: true } : {})}
      {...(shown.typed === undefined ? {} : { typed: shown.typed })}
      onCancel={() => setShown(undefined)}
      onDone={() => {
        refresh();
        onTell({ text: shown.done });
        setShown(undefined);
      }}
    >
      {shown.body}
    </Previewed>
  ) : ask.error ? (
    <p className="callout problem">{ask.error.message}</p>
  ) : null;
  return { view, ask: (make: () => Promise<Shown>) => ask.mutate(make), busy: ask.isPending };
};

/** A client gallery's links: each with its state, a new one, and revoking. */
const Links = ({ path, onTell }: { readonly path: string; readonly onTell: Tell }) => {
  const links = useQuery({
    queryKey: ["links", path],
    queryFn: () => answer(api.links.$get({ query: { path } })),
  });
  const [download, setDownload] = useState(false);
  const [days, setDays] = useState("");
  const [note, setNote] = useState("");
  const job = usePreview(onTell);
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
    <section className="cloud-links">
      <h3>Links</h3>
      {links.data?.length ? (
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
                      kept: await answer(api.links.revoke.$post({ json: { id: l.id } })),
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
      <form className="cloud-form" onSubmit={make}>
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
    </section>
  );
};

/** An item's page: its files and history, live or draft, removing files, and deleting it. */
export const ItemDrawer = (props: {
  readonly path: string;
  readonly onClose: () => void;
  readonly onTell: Tell;
}) => {
  const { path, onTell } = props;
  const item = useQuery({
    queryKey: ["item", path],
    queryFn: () => answer(api.item.$get({ query: { path } })),
  });
  const gallery = path.startsWith("studio/clients/");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const job = usePreview(onTell);
  const toggle = (name: string): void =>
    setPicked((was) => {
      const next = new Set(was);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  const draft = item.data?.item.draft === true;
  const names = [...picked];
  return (
    <Drawer label={path} onClose={props.onClose}>
      <div className="cloud-body">
        {item.error && !gallery && <p className="callout problem">{item.error.message}</p>}
        {item.data && (
          <>
            <p>
              <span className={`badge ${draft ? "draft" : "public"}`}>
                {draft ? "Draft" : "Live"}
              </span>{" "}
              {item.data.item.files.length} files
            </p>
            <ul className="cloud-rows cloud-files">
              {item.data.item.files.map((f) => (
                <li key={f.n}>
                  <label>
                    <input
                      type="checkbox"
                      checked={picked.has(f.name)}
                      onChange={() => toggle(f.name)}
                    />{" "}
                    <span className="muted">{String(f.n).padStart(2, "0")}</span> {f.name}
                  </label>
                  {f.draft && <span className="chip">Draft</span>}
                </li>
              ))}
            </ul>
          </>
        )}
        {gallery && <Links path={path} onTell={onTell} />}
        <div className="cloud-actions">
          {item.data && (
            <button
              type="button"
              className="btn btn--sm"
              disabled={job.busy}
              onClick={() =>
                job.ask(async () => ({
                  kept: await answer(api.items.switch.$post({ json: { path, draft: !draft } })),
                  body: (
                    <p>
                      {draft
                        ? "It shows on the site after the next deploy."
                        : "It leaves every page, search, the sitemap and feeds after the next deploy."}
                    </p>
                  ),
                  label: draft ? "Put live" : "Make a draft",
                  done: draft ? `${path} is live` : `${path} is a draft`,
                }))
              }
            >
              {draft ? "Put live…" : "Make a draft…"}
            </button>
          )}
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy || !names.length}
            onClick={() =>
              job.ask(async () => {
                const kept = await answer(
                  api.items["remove-files"].$post({ json: { path, names } }),
                );
                return {
                  kept,
                  body: (
                    <p>
                      {names.join(", ")}{" "}
                      {gallery
                        ? "leave the gallery, and their files are deleted."
                        : "leave the item; their copies stay on the host until a clean-up."}
                    </p>
                  ),
                  label: `Remove ${names.length === 1 ? "it" : `${names.length} files`}`,
                  danger: true,
                  done: `Removed ${names.length === 1 ? names[0] : `${names.length} files`}`,
                };
              })
            }
          >
            Remove picked…
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() =>
              job.ask(async () => {
                const kept = await answer(api.hosts.check.$post({ json: { path } }));
                const { missing, strays } = kept.check;
                return {
                  kept,
                  body: (
                    <>
                      <p>
                        {missing.length
                          ? `${missing.length} files missing on ${kept.check.host}.`
                          : "Every file is on the host."}
                      </p>
                      <Listed title="Stray files" items={strays} tone="warn" />
                    </>
                  ),
                  label: strays.length ? `Delete ${strays.length} strays` : "Done",
                  danger: strays.length > 0,
                  done: strays.length ? "Strays deleted" : "Host checked",
                };
              })
            }
          >
            Check the host
          </button>
          <button
            type="button"
            className="btn btn--sm btn--danger"
            disabled={job.busy}
            onClick={() =>
              job.ask(async () => {
                const kept = await answer(api.items.remove.$post({ json: { path } }));
                const r = kept.removed;
                return {
                  kept,
                  body: (
                    <p>
                      {gallery
                        ? `Its ${r.links.length} links are revoked and its ${r.hosted} files deleted.`
                        : `Deletes ${r.files.join(", ")}. Its ${r.hosted} files stay on the host until a clean-up.`}
                    </p>
                  ),
                  label: "Delete",
                  danger: true,
                  typed: path,
                  done: `${path} deleted`,
                };
              })
            }
          >
            Delete…
          </button>
        </div>
        {job.view}
        {item.data && item.data.history.length > 0 && (
          <section>
            <h3>History</h3>
            <ol className="cloud-rows">
              {item.data.history.map((r) => (
                <li key={`${r.at} ${r.command}`}>
                  <span className="muted">{r.at.slice(0, 16).replace("T", " ")}</span> {r.command}
                  {r.notes?.length ? <small> {r.notes.join("; ")}</small> : null}
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </Drawer>
  );
};

/** The hosts' upkeep: check, clean up and fill in, each previewed. */
export const HostDrawer = (props: { readonly onClose: () => void; readonly onTell: Tell }) => {
  const job = usePreview(props.onTell);
  return (
    <Drawer label="The hosts" onClose={props.onClose}>
      <div className="cloud-body">
        <p className="muted">
          Each looks first and shows what it would do; nothing changes until you confirm.
        </p>
        <div className="cloud-actions">
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() =>
              job.ask(async () => {
                const kept = await answer(api.hosts.check.$post({ json: {} }));
                const c = kept.check;
                return {
                  kept,
                  body: (
                    <>
                      <p>
                        {c.checked} items on {c.host}: {c.missing.length} files missing,{" "}
                        {c.strays.length} strays.
                      </p>
                      <Listed
                        title="Missing"
                        items={c.missing.map((m) => `${m.path}: ${m.name}`)}
                        tone="problem"
                      />
                      {c.unknown && <p className="callout warn">{c.unknown}</p>}
                      <Listed title="Stray files" items={c.strays} tone="warn" />
                    </>
                  ),
                  label:
                    c.strays.length && !c.unknown ? `Delete ${c.strays.length} strays` : "Done",
                  danger: c.strays.length > 0,
                  done: "Host checked",
                };
              })
            }
          >
            Check the host
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() =>
              job.ask(async () => {
                const kept = await answer(api.hosts.clean.$post());
                const c = kept.cleaned;
                return {
                  kept,
                  body: (
                    <>
                      {c.unknown && <p className="callout warn">{c.unknown}</p>}
                      <p>
                        {c.old.length
                          ? `${c.old.length} old copies no release has used for 30 days.`
                          : "Nothing to clean up."}
                      </p>
                    </>
                  ),
                  label: c.old.length ? `Delete ${c.old.length} copies` : "Done",
                  danger: c.old.length > 0,
                  done: "Host cleaned up",
                };
              })
            }
          >
            Clean up
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() =>
              job.ask(async () => {
                const kept = await answer(api.hosts.fill.$post({ json: {} }));
                const lines = kept.filled.items.flatMap((i) =>
                  i.added.map((a) => `${i.path} ${a}`),
                );
                return {
                  kept,
                  body: lines.length ? (
                    <Listed title="Adds" items={lines} />
                  ) : (
                    <p>Every record has its previews, pins and licenses.</p>
                  ),
                  label: lines.length ? "Fill them in" : "Done",
                  done: "Records filled in",
                };
              })
            }
          >
            Fill in records
          </button>
        </div>
        {job.view}
      </div>
    </Drawer>
  );
};

/** The sidebar's cloud panel: send the folder, open the item picked, look after the hosts. */
export const CloudPanel = (props: {
  readonly folder: string | undefined;
  readonly item: string;
  readonly onTell: Tell;
}) => {
  const [open, setOpen] = useState<"send" | "item" | "hosts">();
  const awaiting = useQuery({
    queryKey: ["awaiting"],
    queryFn: () => answer(api.awaiting.$get()),
  });
  const close = (): void => setOpen(undefined);
  return (
    <section className="cloud">
      <h2>Cloud</h2>
      <div className="cloud-actions">
        <button
          type="button"
          className="btn btn--primary btn--sm"
          disabled={props.folder === undefined}
          onClick={() => setOpen("send")}
        >
          Send this folder…
        </button>
        <button
          type="button"
          className="btn btn--sm"
          disabled={!props.item}
          onClick={() => setOpen("item")}
          title={props.item ? `Open ${props.item}` : "Pick an item or gallery first"}
        >
          Open item
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen("hosts")}>
          Hosts
        </button>
      </div>
      {awaiting.data && awaiting.data.length > 0 && (
        <div className="callout">
          <strong>Awaiting a deploy</strong>
          <small> Commit these records to put them on the site.</small>
          <ul>
            {awaiting.data.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {open === "send" && props.folder !== undefined && (
        <SendDrawer folder={props.folder} onClose={close} onTell={props.onTell} />
      )}
      {open === "item" && <ItemDrawer path={props.item} onClose={close} onTell={props.onTell} />}
      {open === "hosts" && <HostDrawer onClose={close} onTell={props.onTell} />}
    </section>
  );
};
