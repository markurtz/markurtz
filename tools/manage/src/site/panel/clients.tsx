// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Clients page's Client galleries row: every client gallery, and the screens it steps into.
 * A gallery opens its own screen: Show on the site (the dev site's client page, as a client sees
 * it, through a preview link that works only while the tool runs), its details (written into its
 * folder's gallery.yaml at once), its photos (Send puts them in the client bucket), its links
 * (each with Copy and Revoke, and a new one), and Delete. New gallery makes one from a folder.
 *
 * Everything that changes the client bucket or a link is looked at first and runs only as shown,
 * through the tool's own routes; deleting a gallery asks for its address typed out.
 *
 * @module
 */

import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import type { AlbumList } from "../../app/albums/list.ts";
import type { AlbumRow } from "../../app/albums/types.ts";
import type { LinkRow, NewLink } from "../../catalog/links.ts";
import type { GalleryDetails } from "../clients/routes.ts";
import type { Deleted, MadeAlbum } from "../../app/sync/albums.ts";
import { MEDIA_API, readJson } from "./api.ts";
import { PictureGrid } from "./pictures.tsx";
import { CLIENT_WORDS as W } from "./words.ts";

/** Where the row stands: every gallery, one, its photos, or a new one. */
type View =
  | { readonly name: "list" }
  | { readonly name: "one"; readonly id: string }
  | { readonly name: "photos"; readonly id: string; readonly title: string }
  | { readonly name: "new" };

/** A client gallery's address, as the media routes name it. */
export const pathOf = (id: string): string => `studio/clients/${id}`;

/** The gallery the panel last showed on the site, kept while this tab is open. */
export const SHOWN_KEY = "manage:gallery";

/** The client page's address on the site. */
export const CLIENT_PAGE = "/studio/clients/";

/** Takes the site to an address: the preview link's, to show a gallery there. */
export const site = {
  /* v8 ignore next -- the browser's own navigation, which jsdom doesn't do */
  show: (url: string): void => location.assign(url),
};

/** A media route's answer, or its reason as an error. */
const media = <T,>(path: string, body?: unknown, method = "POST"): Promise<T> =>
  readJson<T>(
    path,
    body === undefined ? undefined : { method, body: JSON.stringify(body) },
    MEDIA_API,
  );

/** A preview the tool keeps until it runs: its id, whether it looked at Dev, and what it found. */
interface Looked {
  readonly id: string;
  readonly dev: boolean;
}

/** Runs a kept preview, once. */
const run = (id: string, typed?: string): Promise<unknown> =>
  media(`/cloud/${id}/run`, typed === undefined ? {} : { typed });

/** The gallery the site shows, if the panel put it there in this tab. */
export const shownGallery = (
  store: Pick<Storage, "getItem"> = sessionStorage,
): string | undefined =>
  location.pathname === CLIENT_PAGE ? (store.getItem(SHOWN_KEY) ?? undefined) : undefined;

/** Reads something once, and again when asked. */
const useRead = <T,>(read: () => Promise<T>, key: string) => {
  const [state, setState] = useState<{ value?: T; error?: string }>({});
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    read()
      .then((value) => live && setState({ value }))
      .catch((error: unknown) => live && setState({ error: (error as Error).message }));
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- read again by key or ask
  }, [key, asked]);
  const again = useCallback(() => setAsked((n) => n + 1), []);
  return { ...state, again };
};

/** A text field written when it is left. */
const Field = ({
  label,
  value,
  type = "text",
  placeholder,
  disabled,
  onSave,
}: {
  readonly label: string;
  readonly value: string;
  readonly type?: string;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly onSave: (value: string) => void;
}) => {
  const id = useId();
  const [text, setText] = useState(value);
  const [was, setWas] = useState(value);
  if (value !== was) {
    setWas(value);
    setText(value);
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text !== value) onSave(text);
        }}
      />
    </div>
  );
};

/** A step looked at first: what it does, then the button that does it, or Keep. */
const Ask = ({
  says,
  label,
  danger,
  typed,
  busy,
  onYes,
  onNo,
}: {
  readonly says: string;
  readonly label: string;
  readonly danger?: boolean;
  /** What must be typed to go ahead: a whole gallery's address, to delete it. */
  readonly typed?: string;
  readonly busy: boolean;
  readonly onYes: (typed?: string) => void;
  readonly onNo: () => void;
}) => {
  const id = useId();
  const [text, setText] = useState("");
  return (
    <div className="cl-ask" role="group" aria-labelledby={`${id}-says`}>
      <p id={`${id}-says`}>{says}</p>
      {typed === undefined ? null : (
        <div className="field">
          <label htmlFor={`${id}-t`}>{W.typeToDelete(typed)}</label>
          <input
            id={`${id}-t`}
            value={text}
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
          />
        </div>
      )}
      <div className="pic-actions">
        <button
          type="button"
          className="action"
          data-primary={danger ? undefined : true}
          data-danger={danger ? true : undefined}
          disabled={busy || (typed !== undefined && text !== typed)}
          onClick={() => onYes(typed === undefined ? undefined : text)}
        >
          {label}
        </button>
        <button type="button" className="action" disabled={busy} onClick={onNo}>
          {W.keep}
        </button>
      </div>
    </div>
  );
};

/** What a link's line says of it: its note, when it was made, and what it allows. */
export const linkLine = (l: LinkRow): string =>
  [
    W.made(l.made),
    l.download ? W.downloads : W.viewOnly,
    l.shares.length ? W.shares(l.shares.length) : "",
  ]
    .filter(Boolean)
    .join(" · ");

/**
 * Layout edits made for a gallery before the panel laid it out: they wait beside the settings,
 * and its next Send writes them into gallery.yaml. Listed so none waits unseen, each Discard
 * behind its own confirm.
 */
const Waiting = ({ path }: { readonly path: string }) => {
  const page = useRead(
    () =>
      media<{ draft?: { edits: readonly { title: string }[] } }>(
        `/page?${new URLSearchParams({ id: path })}`,
        undefined,
      ),
    path,
  );
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const edits = page.value?.draft?.edits;
  if (!edits?.length) return null;
  return (
    <section className="cl-details" aria-label={W.waiting}>
      <h3 className="live-head">{W.waiting}</h3>
      <p>{W.waitingSays(edits.length)}</p>
      <ul className="checks" aria-label={W.waiting}>
        {edits.map((e, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- the same title can come twice
          <li key={i}>{e.title}</li>
        ))}
      </ul>
      {asking ? (
        <Ask
          says={W.discardSays(edits.length)}
          label={W.discard}
          danger
          busy={busy}
          onNo={() => setAsking(false)}
          onYes={() => {
            setBusy(true);
            setError(undefined);
            media<unknown>("/page/draft", { album: path, draft: null }, "PUT")
              .then(() => {
                setAsking(false);
                page.again();
              })
              .catch((e: unknown) => setError((e as Error).message))
              .finally(() => setBusy(false));
          }}
        />
      ) : (
        <button type="button" className="action" onClick={() => setAsking(true)}>
          {W.discard}
        </button>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};

/** A gallery's links: each with its state, Copy and Revoke, and a new one. */
const Links = ({ id }: { readonly id: string }) => {
  const path = pathOf(id);
  const links = useRead(
    () => media<LinkRow[]>(`/links?${new URLSearchParams({ path })}`, undefined),
    path,
  );
  const formId = useId();
  const [download, setDownload] = useState(false);
  const [days, setDays] = useState("");
  const [note, setNote] = useState("");
  const [ask, setAsk] = useState<
    | { kind: "new"; look: Looked & { link: NewLink } }
    | { kind: "revoke"; look: Looked; link: LinkRow }
  >();
  const [made, setMade] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  const doing = async (what: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await what();
    } catch (e) {
      setSaid((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const make = (e: FormEvent): void => {
    e.preventDefault();
    void doing(async () => {
      const look = await media<Looked & { link: NewLink }>("/links/new", {
        path,
        download,
        ...(days ? { days: Number(days) } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setAsk({ kind: "new", look });
    });
  };
  const copy = (url: string): void => {
    void navigator.clipboard.writeText(url).then(
      () => setSaid(W.copied),
      () => setSaid(W.copyFailed),
    );
  };
  return (
    <section className="cl-links" aria-labelledby={`${formId}-h`}>
      <h3 id={`${formId}-h`} className="live-head">
        {W.links}
      </h3>
      {links.error ? <p role="alert">{links.error}</p> : null}
      {links.value === undefined && !links.error ? <p className="quiet">{W.reading}</p> : null}
      {links.value?.length === 0 ? <p className="quiet">{W.noLinks}</p> : null}
      {links.value?.length ? (
        <ul className="cl-list" aria-label={W.links}>
          {links.value.map((l) => (
            <li key={l.id} className="cl-link" data-state={l.state}>
              <span className="row-name">{l.note ?? l.id}</span>
              <span className="chip" data-state={l.state}>
                {W.state[l.state]}
              </span>
              <span className="row-detail">{linkLine(l)}</span>
              {l.url ? (
                <span className="pic-actions">
                  <button
                    type="button"
                    className="action"
                    aria-label={W.copyOf(l.note ?? l.id)}
                    onClick={() => copy(l.url as string)}
                  >
                    {W.copy}
                  </button>
                  <button
                    type="button"
                    className="action"
                    data-danger
                    disabled={busy}
                    aria-label={W.revokeOf(l.note ?? l.id)}
                    onClick={() =>
                      void doing(async () => {
                        const look = await media<Looked>("/links/revoke", { path, id: l.id });
                        setAsk({ kind: "revoke", look, link: l });
                      })
                    }
                  >
                    {W.revoke}
                  </button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {ask?.kind === "revoke" ? (
        <Ask
          says={`${W.revokeSays(ask.link.note ?? ask.link.id)}${ask.look.dev ? ` ${W.onDev}` : ""}`}
          label={W.revoke}
          danger
          busy={busy}
          onNo={() => setAsk(undefined)}
          onYes={() =>
            void doing(async () => {
              await run(ask.look.id);
              setAsk(undefined);
              setSaid(W.revoked);
              setMade(undefined);
              links.again();
            })
          }
        />
      ) : null}
      {ask?.kind === "new" ? (
        <Ask
          says={`${W.newSays(ask.look.link.download, days ? Number(days) : undefined)}${ask.look.dev ? ` ${W.onDev}` : ""}`}
          label={W.makeLink}
          busy={busy}
          onNo={() => setAsk(undefined)}
          onYes={() =>
            void doing(async () => {
              const done = (await run(ask.look.id)) as { done?: NewLink };
              setAsk(undefined);
              setMade(done.done?.url);
              setSaid(W.linkMade);
              setNote("");
              setDays("");
              setDownload(false);
              links.again();
            })
          }
        />
      ) : null}
      {made ? (
        <p className="cl-made">
          <span className="row-detail">{W.newLinkIs}</span>
          <button type="button" className="action" data-primary onClick={() => copy(made)}>
            {W.copyNew}
          </button>
        </p>
      ) : null}
      {said ? <output>{said}</output> : null}
      {ask ? null : (
        <form className="cl-form" aria-label={W.newLink} onSubmit={make}>
          <h4 className="live-head">{W.newLink}</h4>
          <label className="cl-check">
            <input
              type="checkbox"
              checked={download}
              onChange={(e) => setDownload(e.target.checked)}
            />
            {W.allowDownloads}
          </label>
          <div className="field">
            <label htmlFor={`${formId}-d`}>{W.days}</label>
            <input
              id={`${formId}-d`}
              type="number"
              min="1"
              inputMode="numeric"
              placeholder={W.noEnd}
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={`${formId}-n`}>{W.note}</label>
            <input
              id={`${formId}-n`}
              placeholder={W.noteHelp}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <button type="submit" className="action" disabled={busy}>
            {W.lookFirst}
          </button>
        </form>
      )}
    </section>
  );
};

/** One gallery's screen: show it, its details, photos, links, and Delete. */
const One = ({
  row,
  onBack,
  onPhotos,
  onGone,
}: {
  readonly row: AlbumRow | undefined;
  readonly onBack: () => void;
  readonly onPhotos: (title: string) => void;
  readonly onGone: () => void;
}) => {
  const id = row?.id.slice(pathOf("").length) ?? "";
  const path = pathOf(id);
  const details = useRead(
    () => media<GalleryDetails>(`/clients/details?${new URLSearchParams({ path })}`, undefined),
    path,
  );
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  const [gone, setGone] = useState<Looked & { deleted: Deleted }>();
  const doing = async (what: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setSaid(undefined);
    try {
      await what();
    } catch (e) {
      setSaid((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const write = (stamp: string, key: "title" | "place" | "date", value: string): void => {
    void doing(async () => {
      const res = await fetch(`${MEDIA_API}/clients/details`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path, stamp, set: { [key]: value } }),
      });
      if (res.status === 409) setSaid(W.detailsMoved);
      else if (!res.ok) setSaid(((await res.json()) as { error: string }).error);
      else setSaid(W.detailsWritten);
      details.again();
    });
  };
  if (!row) return <p className="quiet">{W.gone}</p>;
  const d = details.value;
  const editable = d?.folder !== undefined && d.here && d.problem === undefined;
  // Its own title, once gallery.yaml gives one; until then the name the list knows it by.
  const title = d?.title ?? row.title;
  return (
    <section className="cl-one" aria-label={W.galleryOf(title)}>
      <button type="button" className="action" onClick={onBack}>
        {W.back}
      </button>
      <h3 className="live-head">{title}</h3>
      <p className="quiet">
        {row.empty ? W.notSent : W.photosSent(row.count)} · {W.folders(row.folders)}
      </p>
      <div className="pic-bar">
        <button
          type="button"
          className="action"
          data-primary
          disabled={busy || row.empty === true}
          onClick={() =>
            void doing(async () => {
              const { url } = await media<{ url: string }>("/clients/preview", { gallery: id });
              sessionStorage.setItem(SHOWN_KEY, id);
              site.show(url);
            })
          }
        >
          {W.show}
        </button>
        <button type="button" className="action" onClick={() => onPhotos(title)}>
          {W.photos}
        </button>
      </div>
      {row.empty ? <p className="quiet">{W.sendFirst}</p> : <p className="quiet">{W.showHelp}</p>}
      <section className="cl-details" aria-label={W.details}>
        <h3 className="live-head">{W.details}</h3>
        {details.error ? <p role="alert">{details.error}</p> : null}
        {d?.folder === undefined && d ? <p className="quiet">{W.attachFirst}</p> : null}
        {d?.folder !== undefined && !d.here ? (
          <p className="quiet">{W.unplugged(d.folder)}</p>
        ) : null}
        {d?.problem ? <p role="alert">{W.unreadable(d.problem)}</p> : null}
        {d ? (
          <>
            <Field
              label={W.title}
              value={d.title ?? ""}
              placeholder={row.title}
              disabled={!editable || busy}
              onSave={(v) => write(d.stamp, "title", v)}
            />
            <Field
              label={W.place}
              value={d.place ?? ""}
              disabled={!editable || busy}
              onSave={(v) => write(d.stamp, "place", v)}
            />
            <Field
              label={W.date}
              type="date"
              value={d.date ?? ""}
              disabled={!editable || busy}
              onSave={(v) => write(d.stamp, "date", v)}
            />
            <p className="field-help">{W.detailsHelp}</p>
          </>
        ) : null}
      </section>
      <Waiting path={path} />
      {row.empty ? null : <Links id={id} />}
      {said ? <output>{said}</output> : null}
      <section className="cl-delete" aria-label={W.delete}>
        {gone ? (
          <Ask
            says={`${W.deleteSays(gone.deleted)}${gone.dev ? ` ${W.onDev}` : ""}`}
            label={W.delete}
            danger
            typed={path}
            busy={busy}
            onNo={() => setGone(undefined)}
            onYes={(typed) =>
              void doing(async () => {
                await run(gone.id, typed);
                onGone();
              })
            }
          />
        ) : (
          <button
            type="button"
            className="action"
            data-danger
            disabled={busy}
            onClick={() =>
              void doing(async () => {
                setGone(await media<Looked & { deleted: Deleted }>("/albums/delete", { id: path }));
              })
            }
          >
            {W.deleteGallery}
          </button>
        )}
      </section>
    </section>
  );
};

/** New gallery: a title, an optional short name, and the folder its photos are in. */
const New = ({
  onBack,
  onMade,
}: {
  readonly onBack: () => void;
  readonly onMade: (id: string) => void;
}) => {
  const id = useId();
  const [title, setTitle] = useState("");
  const [name, setName] = useState("");
  const [folder, setFolder] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [look, setLook] = useState<Looked & { made: MadeAlbum }>();
  const doing = async (what: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await what();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    void doing(async () => {
      setLook(
        await media<Looked & { made: MadeAlbum }>("/albums/new", {
          kind: "gallery",
          title,
          ...(name.trim() ? { name: name.trim() } : {}),
          folders: [{ path: folder as string }],
        }),
      );
    });
  };
  return (
    <section className="cl-new" aria-label={W.newGallery}>
      <button type="button" className="action" onClick={onBack}>
        {W.back}
      </button>
      <h3 className="live-head">{W.newGallery}</h3>
      {look ? (
        <Ask
          says={W.newGallerySays(look.made.path, look.made.folders)}
          label={W.makeIt}
          busy={busy}
          onNo={() => setLook(undefined)}
          onYes={() =>
            void doing(async () => {
              await run(look.id);
              onMade(look.made.path.slice(pathOf("").length));
            })
          }
        />
      ) : (
        <form onSubmit={submit} aria-label={W.newGallery}>
          <div className="field">
            <label htmlFor={`${id}-t`}>{W.title}</label>
            <input id={`${id}-t`} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-n`}>{W.shortName}</label>
            <input
              id={`${id}-n`}
              value={name}
              placeholder={W.fromTitle}
              onChange={(e) => setName(e.target.value)}
            />
            <p className="field-help">{W.shortNameHelp}</p>
          </div>
          <p className="quiet">{folder ?? W.noFolder}</p>
          <div className="pic-actions">
            <button
              type="button"
              className="action"
              disabled={busy}
              onClick={() =>
                void doing(async () => {
                  const { paths } = await media<{ paths: string[] }>("/pick-folders", {});
                  if (paths[0]) setFolder(paths[0]);
                })
              }
            >
              {W.pickFolder}
            </button>
            <button
              type="submit"
              className="action"
              data-primary
              disabled={busy || !title.trim() || !folder}
            >
              {W.lookFirst}
            </button>
          </div>
        </form>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};

/** The Client galleries row's editor. */
export const Galleries = () => {
  const list = useRead(() => media<AlbumList>("/albums", undefined), "galleries");
  const [view, setView] = useState<View>(() => {
    const shown = shownGallery();
    return shown ? { name: "one", id: shown } : { name: "list" };
  });
  const galleries = (list.value?.albums ?? []).filter((a) => a.kind === "gallery");
  const rowOf = (id: string): AlbumRow | undefined => galleries.find((g) => g.id === pathOf(id));
  const toList = (): void => {
    sessionStorage.removeItem(SHOWN_KEY);
    setView({ name: "list" });
  };

  if (list.error) return <p role="alert">{W.unread(list.error)}</p>;
  if (!list.value) return <p className="quiet">{W.reading}</p>;
  if (view.name === "new")
    return (
      <New
        onBack={toList}
        onMade={(id) => {
          list.again();
          setView({ name: "one", id });
        }}
      />
    );
  if (view.name === "photos")
    return (
      <section className="cl-photos" aria-label={W.photosOf(view.title)}>
        <button
          type="button"
          className="action"
          onClick={() => {
            list.again();
            setView({ name: "one", id: view.id });
          }}
        >
          {W.backTo(view.title)}
        </button>
        <PictureGrid album={pathOf(view.id)} stamp={view.id} covers={[]} send />
      </section>
    );
  if (view.name === "one")
    return (
      <One
        key={view.id}
        row={rowOf(view.id)}
        onBack={toList}
        onPhotos={(title) => setView({ name: "photos", id: view.id, title })}
        onGone={() => {
          list.again();
          toList();
        }}
      />
    );
  return (
    <section className="cl-galleries" aria-label={W.galleries}>
      <div className="pic-bar">
        <button
          type="button"
          className="action"
          data-primary
          onClick={() => setView({ name: "new" })}
        >
          {W.newGallery}
        </button>
      </div>
      {list.value.problems.length ? (
        <ul className="checks">
          {list.value.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      {galleries.length ? (
        <ul className="rows" aria-label={W.galleries}>
          {galleries.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                className="row"
                onClick={() => setView({ name: "one", id: g.id.slice(pathOf("").length) })}
              >
                <span className="row-name">{g.title}</span>
                <span className="row-detail">
                  {[g.year, g.empty ? W.notSent : W.photosSent(g.count)]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet">{W.none}</p>
      )}
    </section>
  );
};
