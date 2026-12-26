// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Clients page's Client galleries row: every client gallery, and the screens it steps into.
 * A gallery opens its own screen: Show on the site (the dev site's client page, as a client sees
 * it, through a preview link that works only while the tool runs), its details (written into its
 * folder's gallery.yaml at once), its page (laid out in rows, as a page of the site), its photos (Send puts them in the client bucket), its links
 * (each with Copy and Revoke, and a new one), and Delete. New gallery makes one from a folder.
 *
 * Everything that changes the client bucket or a link is looked at first and runs only as shown,
 * through the tool's own routes; deleting a gallery asks for its address typed out.
 *
 * @module
 */

import {
  type FormEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AlbumList } from "../../app/albums/list.ts";
import type { AlbumRow } from "../../app/albums/types.ts";
import type { LinkRow, NewLink } from "../../catalog/links.ts";
import type { GalleryDetails } from "../clients/routes.ts";
import type { Deleted, MadeAlbum } from "../../app/sync/albums.ts";
import { MEDIA_API, readJson } from "./api.ts";
import type { EditorProps, ToolProps } from "./registry.ts";
import { keepPlace } from "./state.ts";
import { Icon } from "./kit/icons.tsx";
import { Add, Group, useEscape } from "./kit/parts.tsx";
import { GalleryPage, readLayout, type YamlTurn, yamlTurn } from "./layout.tsx";
import { PictureGrid } from "./pictures.tsx";
import { keep as keepPictures, useOnGrid } from "./pictures/model.ts";
import { setPublishAs } from "./publishAs.ts";
import { CLIENT_WORDS as W, PICTURE_WORDS } from "./words.ts";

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

/** The galleries' list: the Client galleries row's screen, on the client page. */
export const GALLERIES_PLACE = {
  address: CLIENT_PAGE,
  screen: { name: "row", row: "galleries" },
} as const;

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
  // The latest read function, so a caller's new one each render reads nothing new by itself.
  const reader = useRef(read);
  useEffect(() => {
    reader.current = read;
  });
  const [state, setState] = useState<{ value?: T; error?: string; at?: string }>({});
  const [asked, setAsked] = useState(0);
  const at = `${key}#${asked}`;
  useEffect(() => {
    let live = true;
    reader
      .current()
      .then((value) => {
        if (live) setState({ value, at });
        return at;
      })
      .catch((error: unknown) => {
        if (live) setState({ error: (error as Error).message, at });
      });
    return () => {
      live = false;
    };
  }, [at]);
  const again = useCallback(() => setAsked((n) => n + 1), []);
  // Whether the read asked for last hasn't answered yet: what it holds may be a read behind.
  return { value: state.value, error: state.error, pending: state.at !== at, again };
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

/** Puts the focus on an element once it is drawn, scrolled into view if it isn't. */
const useFocused = <T extends HTMLElement>(given?: RefObject<T | null>): RefObject<T | null> => {
  const own = useRef<T>(null);
  const ref = given ?? own;
  useLayoutEffect(() => {
    ref.current?.scrollIntoView?.({ block: "nearest" });
    ref.current?.focus({ preventScroll: true });
  }, [ref]);
  return ref;
};

/** Focuses an element once the screen is drawn again: after a question goes, say. */
const focusSoon = (ref: RefObject<HTMLElement | null>): void => {
  setTimeout(() => ref.current?.focus(), 0);
};

/** A screen's heading, which takes the focus as the screen opens. */
const ScreenHead = ({
  text,
  at,
}: {
  readonly text: string;
  readonly at?: RefObject<HTMLHeadingElement | null>;
}) => {
  const ref = useFocused(at);
  return (
    <h3 className="live-head" tabIndex={-1} ref={ref}>
      {text}
    </h3>
  );
};

/** What a step said, which takes the focus as it is said (drawn anew for each saying). */
const Said = ({ text }: { readonly text: string }) => {
  const ref = useFocused<HTMLOutputElement>();
  return (
    <output tabIndex={-1} ref={ref}>
      {text}
    </output>
  );
};

/**
 * What a step said, and a count of the times something was said: the same words said again are
 * drawn anew, so they take the focus and are read out again.
 */
const useSaid = (): [string | undefined, (text: string | undefined) => void, number] => {
  const [said, setSaid] = useState<{ text: string | undefined; at: number }>({
    text: undefined,
    at: 0,
  });
  const say = useCallback(
    (text: string | undefined) => setSaid((was) => ({ text, at: was.at + 1 })),
    [],
  );
  return [said.text, say, said.at];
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
  // The whole question in view, its buttons too, with its field to type in, or its safe answer,
  // focused.
  const box = useRef<HTMLFieldSetElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    box.current?.scrollIntoView?.({ block: "nearest" });
    (field.current ?? keep.current)?.focus({ preventScroll: true });
  }, []);
  // Escape is its safe answer, unless the other is already on its way.
  useEscape(box, () => busy || onNo());
  return (
    <fieldset className="cl-ask" aria-labelledby={`${id}-says`} ref={box}>
      <p id={`${id}-says`}>{says}</p>
      {typed === undefined ? null : (
        <div className="field">
          <label htmlFor={`${id}-t`}>{W.typeToDelete(typed)}</label>
          <input
            id={`${id}-t`}
            ref={field}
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
        <button type="button" className="action" disabled={busy} onClick={onNo} ref={keep}>
          {W.keep}
        </button>
      </div>
    </fieldset>
  );
};

/** What a link's line says of it: its note, when it was made, and what it allows. */
export const linkLine = (l: LinkRow): string =>
  [
    W.made(l.made),
    l.state === "revoked" ? "" : l.ends ? W.ends(l.ends, l.state === "expired") : W.endless,
    l.download ? W.downloads : W.viewOnly,
    W.sharing(l.shareOne, l.shareSets),
    l.state === "live" ? W.opened(l.opened) : "",
    l.shares.length ? W.shares(l.shares.length) : "",
  ]
    .filter(Boolean)
    .join(" · ");

/** A gallery's links: each with its state, Copy and Revoke, and a new one. */
const Links = ({ id }: { readonly id: string }) => {
  const path = pathOf(id);
  const links = useRead(
    () => media<LinkRow[]>(`/links?${new URLSearchParams({ path })}`, undefined),
    path,
  );
  const formId = useId();
  const head = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  // Opened, the new link's form takes the focus on its first choice.
  const newLinkForm = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (adding) newLinkForm.current?.querySelector("input")?.focus();
  }, [adding]);
  const [download, setDownload] = useState(false);
  const [shareOne, setShareOne] = useState(true);
  const [shareSets, setShareSets] = useState(true);
  const [days, setDays] = useState("");
  const [note, setNote] = useState("");
  const [ask, setAsk] = useState<
    | { kind: "new"; look: Looked & { link: NewLink } }
    | { kind: "revoke"; look: Looked; link: LinkRow }
  >();
  const [made, setMade] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid, saidAt] = useSaid();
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
        shareOne,
        shareSets,
        ...(days ? { days: Number(days) } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setAsk({ kind: "new", look });
    });
  };
  const copy = (url: string): void => {
    // The browser gives no clipboard to a page opened by a plain http address on the network.
    const board = navigator.clipboard as Clipboard | undefined;
    if (!board) return setSaid(W.copyFailed);
    void board.writeText(url).then(
      () => setSaid(W.copied),
      () => setSaid(W.copyFailed),
    );
    return undefined;
  };
  return (
    <div className="cl-links" tabIndex={-1} ref={head}>
      <Group
        label={W.links}
        action={
          ask || adding || links.value?.length === 0 ? undefined : (
            <Add label={W.addLink} onClick={() => setAdding(true)} />
          )
        }
      >
        {links.error ? <p role="alert">{links.error}</p> : null}
        {links.value === undefined && !links.error ? <p className="quiet">{W.reading}</p> : null}
        {/* Sent, with no link yet: the next step is a link, offered as the way on. */}
        {links.value?.length === 0 && !adding && !ask ? (
          <p className="cl-made">
            <span className="row-detail">{W.noLinks}</span>
            <button type="button" className="action" data-primary onClick={() => setAdding(true)}>
              {W.addLink}
            </button>
          </p>
        ) : null}
        {links.value?.length ? (
          <ul className="k-links" aria-label={W.links}>
            {links.value.map((l) => (
              <li key={l.id} className="k-link" data-state={l.state}>
                <Icon name="link" />
                <span className="k-link-name">{l.note ?? l.id}</span>
                <span className="k-link-line">
                  {l.state === "live" ? null : (
                    <span className="chip" data-state={l.state}>
                      {W.state[l.state]}
                    </span>
                  )}
                  {linkLine(l)}
                </span>
                {l.url ? (
                  <span className="k-link-do">
                    <button
                      type="button"
                      className="k-icon-button"
                      disabled={busy}
                      aria-label={W.showAsOf(l.note ?? l.id)}
                      title={W.showAs}
                      onClick={() =>
                        void doing(async () => {
                          const { url } = await media<{ url: string }>("/clients/preview", {
                            gallery: id,
                            as: {
                              download: l.download,
                              shareOne: l.shareOne,
                              shareSets: l.shareSets,
                            },
                          });
                          sessionStorage.setItem(SHOWN_KEY, id);
                          site.show(url);
                        })
                      }
                    >
                      <Icon name="eye" />
                    </button>
                    <button
                      type="button"
                      className="k-icon-button"
                      aria-label={W.copyOf(l.note ?? l.id)}
                      title={W.copy}
                      onClick={() => copy(l.url as string)}
                    >
                      <Icon name="copy" />
                    </button>
                    <button
                      type="button"
                      className="k-icon-button"
                      data-danger
                      disabled={busy}
                      aria-label={W.revokeOf(l.note ?? l.id)}
                      title={W.revoke}
                      onClick={() =>
                        void doing(async () => {
                          const look = await media<Looked>("/links/revoke", { path, id: l.id });
                          setAsk({ kind: "revoke", look, link: l });
                        })
                      }
                    >
                      <Icon name="trash" />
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
            label={W.revokeIt}
            danger
            busy={busy}
            onNo={() => {
              setAsk(undefined);
              focusSoon(head);
            }}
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
            says={`${W.newSays(ask.look.link, days ? Number(days) : undefined)}${ask.look.dev ? ` ${W.onDev}` : ""}`}
            label={W.makeLink}
            busy={busy}
            onNo={() => {
              setAsk(undefined);
              focusSoon(head);
            }}
            onYes={() =>
              void doing(async () => {
                const done = (await run(ask.look.id)) as { done?: NewLink };
                setAsk(undefined);
                setMade(done.done?.url);
                setSaid(W.linkMade);
                setNote("");
                setDays("");
                setDownload(false);
                setShareOne(true);
                setShareSets(true);
                setAdding(false);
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
        {said ? <Said key={saidAt} text={said} /> : null}
        {ask || !adding ? null : (
          <form className="cl-form" aria-label={W.newLink} onSubmit={make} ref={newLinkForm}>
            <label className="cl-check">
              <input
                type="checkbox"
                checked={download}
                onChange={(e) => setDownload(e.target.checked)}
              />
              {W.allowDownloads}
            </label>
            <label className="cl-check">
              <input
                type="checkbox"
                checked={shareOne}
                onChange={(e) => setShareOne(e.target.checked)}
              />
              {W.allowShareOne}
            </label>
            <label className="cl-check">
              <input
                type="checkbox"
                checked={shareSets}
                onChange={(e) => setShareSets(e.target.checked)}
              />
              {W.allowShareSets}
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
            <div className="k-add-words-do">
              <button type="submit" className="pill" disabled={busy}>
                {W.lookFirst}
              </button>
              <button type="button" className="pill" onClick={() => setAdding(false)}>
                {W.cancel}
              </button>
            </div>
          </form>
        )}
      </Group>
    </div>
  );
};

/**
 * One gallery's screen, laid out as its page: Top (its details, then Layout and cover), its Links,
 * its Body ending in Everything else, then Delete. Photos holds its pictures and Send.
 */
const One = ({
  row,
  onBack,
  onPhotos,
  onTitle,
  onGone,
  inPanel = false,
  onRow,
  reading = false,
}: {
  readonly row: AlbumRow | undefined;
  /** Whether the list is being read again: a gallery it doesn't hold may be one just made. */
  readonly reading?: boolean;
  /** In the panel, whose Back steps back from the gallery and from its page's rows. */
  readonly inPanel?: boolean;
  readonly onRow?: (back: (() => void) | undefined, title: string) => void;
  readonly onBack: () => void;
  readonly onPhotos: (title: string) => void;
  /** Hears its title, as gallery.yaml gives it: the foot's Send opens its photos under it. */
  readonly onTitle?: (title: string) => void;
  readonly onGone: () => void;
}) => {
  const id = row?.id.slice(pathOf("").length) ?? "";
  const path = pathOf(id);
  // A gallery the list doesn't hold yet (just made, or gone) is read once it does.
  const details = useRead(
    () =>
      row
        ? media<GalleryDetails>(`/clients/details?${new URLSearchParams({ path })}`, undefined)
        : new Promise<GalleryDetails>(() => undefined),
    path,
  );
  const layout = useRead(
    () =>
      row ? readLayout(path) : new Promise<Awaited<ReturnType<typeof readLayout>>>(() => undefined),
    path,
  );
  const [busy, setBusy] = useState(false);
  const [said, setSaid, saidAt] = useSaid();
  const [gone, setGone] = useState<Looked & { deleted: Deleted }>();
  const deleting = useRef<HTMLButtonElement>(null);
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
  // Details are written one after another, each over the version the last write left, so a write
  // made while another is on its way isn't lost; what they say doesn't take the focus from the
  // next field. The page's layout is in the same gallery.yaml, so the two share one turn: a
  // detail written after a layout edit, or the other way round, goes over the version that left.
  const turnRef = useRef<YamlTurn>(yamlTurn());
  const [wrote, setWrote] = useState<{ text: string; alert: boolean }>();
  const readAgain = () => {
    details.again();
    layout.again();
  };
  const write = (key: "title" | "place" | "date", value: string): void => {
    const step = async (): Promise<void> => {
      try {
        const res = await fetch(`${MEDIA_API}/clients/details`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          // Until a write answers, the version read is the one to write over.
          body: JSON.stringify({
            path,
            stamp: turnRef.current.stamp ?? details.value?.stamp,
            set: { [key]: value },
          }),
        });
        const got = (await res.json().catch(() => ({}))) as Partial<GalleryDetails> & {
          error?: string;
        };
        if (got.stamp !== undefined) turnRef.current.stamp = got.stamp;
        if (res.status === 409) setWrote({ text: W.detailsMoved, alert: true });
        else if (!res.ok) setWrote({ text: got.error ?? res.statusText, alert: true });
        else setWrote({ text: W.detailsWritten, alert: false });
        // The page shows the same file: it is read again with the details.
        readAgain();
      } catch (e) {
        // The tool didn't answer: said where a write's news goes, and the next write still runs.
        setWrote({ text: (e as Error).message, alert: true });
      }
    };
    turnRef.current.queue = turnRef.current.queue.then(step);
  };
  // Its name for the panel's Back from a row of its page.
  const named = details.value?.title ?? row?.title ?? "";
  const titled = useCallback(
    (back: (() => void) | undefined) => onRow?.(back, named),
    [onRow, named],
  );
  useEffect(() => {
    if (named) onTitle?.(named);
  }, [onTitle, named]);
  // Gone for good: the next visit to the page opens the list, not this again.
  const notHere = !row && !reading;
  useEffect(() => {
    if (notHere) sessionStorage.removeItem(SHOWN_KEY);
  }, [notHere]);
  // Not in the list: gone, unless the list is still being read, as just after it was made.
  if (!row)
    return reading ? (
      <p className="quiet">{W.reading}</p>
    ) : (
      <>
        {inPanel ? null : (
          <button type="button" className="action" onClick={onBack}>
            {W.back}
          </button>
        )}
        <p className="quiet">{W.gone}</p>
      </>
    );
  const d = details.value;
  const editable = d?.folder !== undefined && d.here && d.problem === undefined;
  // Its own title, once gallery.yaml gives one; until then the name the list knows it by.
  const title = d?.title ?? row.title;
  const head = (
    <>
      {inPanel ? null : (
        <button type="button" className="action" onClick={onBack}>
          {W.back}
        </button>
      )}
      <ScreenHead text={title} />
      <p className="quiet">
        {row.empty ? W.notSent : W.photosSent(row.count)} · {W.folders(row.folders)}
      </p>
      <div className="pic-bar">
        <button type="button" className="action" data-primary onClick={() => onPhotos(title)}>
          {W.photos}
        </button>
        <button
          type="button"
          className="action"
          disabled={busy || (row.empty === true && row.folders === 0)}
          title={row.empty ? W.showDraft : W.showHelp}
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
      </div>
    </>
  );
  const detailFields = (
    <div className="cl-details">
      {details.error ? <p role="alert">{details.error}</p> : null}
      {d?.folder === undefined && d ? <p className="quiet">{W.attachFirst}</p> : null}
      {d?.folder !== undefined && !d.here ? <p className="quiet">{W.unplugged(d.folder)}</p> : null}
      {d?.problem ? <p role="alert">{W.unreadable(d.problem)}</p> : null}
      {d ? (
        <>
          <Field
            label={W.title}
            value={d.title ?? ""}
            placeholder={row.title}
            disabled={!editable || busy}
            onSave={(v) => write("title", v)}
          />
          <div className="k-cols">
            <Field
              label={W.place}
              value={d.place ?? ""}
              disabled={!editable || busy}
              onSave={(v) => write("place", v)}
            />
            <Field
              label={W.date}
              type="date"
              value={d.date ?? ""}
              disabled={!editable || busy}
              onSave={(v) => write("date", v)}
            />
          </div>
          {wrote?.alert ? <p role="alert">{wrote.text}</p> : null}
          {wrote && !wrote.alert ? <output>{wrote.text}</output> : null}
        </>
      ) : null}
    </div>
  );
  const after = (
    <>
      {said ? <Said key={saidAt} text={said} /> : null}
      <section className="cl-delete" aria-label={W.delete}>
        {gone ? (
          <Ask
            says={`${W.deleteSays(gone.deleted)}${gone.dev ? ` ${W.onDev}` : ""}`}
            label={W.delete}
            danger
            typed={path}
            busy={busy}
            onNo={() => {
              setGone(undefined);
              focusSoon(deleting);
            }}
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
            ref={deleting}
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
    </>
  );
  const around = {
    head,
    ...(inPanel && { onRow: titled }),
    topFirst: detailFields,
    between: row.empty ? undefined : <Links id={id} />,
    after,
  };
  // The gallery's page: Top (its details, Layout and cover), Links, then Body, as the site shows it.
  if (layout.value)
    return (
      <GalleryPage
        path={path}
        title={title}
        first={layout.value}
        onBack={onBack}
        around={around}
        turn={turnRef}
      />
    );
  return (
    <section className="cl-one" aria-label={W.galleryOf(title)}>
      {head}
      {layout.error ? <p role="alert">{W.unreadable(layout.error)}</p> : null}
      {detailFields}
      {around.between}
      {after}
    </section>
  );
};

/** New gallery: a title, an optional short name, and the folder its photos are in. */
const New = ({
  onBack,
  onMade,
  inPanel,
}: {
  readonly onBack: () => void;
  readonly onMade: (id: string) => void;
  /** In the panel, whose own Back steps back to the galleries: then it has none of its own. */
  readonly inPanel?: boolean;
}) => {
  const id = useId();
  const [title, setTitle] = useState("");
  const [name, setName] = useState("");
  const [folder, setFolder] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [look, setLook] = useState<Looked & { made: MadeAlbum }>();
  const head = useRef<HTMLHeadingElement>(null);
  // A refusal takes the focus, so it is heard and never missed.
  const refused = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) refused.current?.focus();
  }, [error]);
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
    // The button waits for a title and a folder; with no folder there is nothing to send.
    const from = (folder ?? "").trim();
    void doing(async () => {
      setLook(
        await media<Looked & { made: MadeAlbum }>("/albums/new", {
          kind: "gallery",
          title,
          ...(name.trim() ? { name: name.trim() } : {}),
          folders: [{ path: from }],
        }),
      );
    });
  };
  return (
    <section className="cl-new" aria-label={W.newGallery}>
      {inPanel ? null : (
        <button type="button" className="action" onClick={onBack}>
          {W.back}
        </button>
      )}
      <ScreenHead text={W.newGallery} at={head} />
      {look ? (
        <Ask
          says={W.newGallerySays(
            look.made.path,
            look.made.folders,
            look.made.titled,
            look.made.found,
          )}
          label={W.makeIt}
          busy={busy}
          onNo={() => {
            setLook(undefined);
            focusSoon(head);
          }}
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
          <div className="field">
            <label htmlFor={`${id}-f`}>{W.folder}</label>
            {/* Off a Mac, or where the folder picker can't open, its path is pasted here. */}
            <input
              id={`${id}-f`}
              value={folder ?? ""}
              placeholder={W.folderHelp}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setFolder(e.target.value || undefined)}
            />
          </div>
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
              disabled={busy || !title.trim() || !folder?.trim()}
            >
              {W.lookFirst}
            </button>
          </div>
        </form>
      )}
      {error ? (
        <p role="alert" ref={refused} tabIndex={-1}>
          {error}
        </p>
      ) : null}
    </section>
  );
};

/** A gallery's photos: the page's grid, with Send; its Back takes the focus as it opens. */
const Photos = ({
  id,
  title,
  onBack,
  inner,
}: {
  readonly id: string;
  readonly title: string;
  readonly onBack: () => void;
  /** The panel's Back: back to the gallery from the photos, else to them from their screens. */
  readonly inner?: EditorProps["inner"] | undefined;
}) => {
  const back = useFocused<HTMLButtonElement>();
  // A picture or Send open has its own Back, to the photos: one way back at a time.
  const onGrid = useOnGrid(pathOf(id));
  // In the panel, its Back steps back to the gallery while the photos show; the workspace sets it
  // for its own screens, and gives it up as the photos show again.
  useEffect(() => {
    if (onGrid) inner?.({ to: title, back: onBack });
  }, [onGrid, inner, title, onBack]);
  return (
    <section className="cl-photos" aria-label={W.photosOf(title)}>
      {onGrid && !inner ? (
        <button type="button" className="action" ref={back} onClick={onBack}>
          {W.backTo(title)}
        </button>
      ) : null}
      <PictureGrid album={pathOf(id)} stamp={id} covers={[]} send {...(inner ? { inner } : {})} />
    </section>
  );
};

/**
 * The menu's Client galleries, from any page: the galleries' list, where New gallery is. On the
 * client page it steps there; from another page the site goes to the client page, the panel kept
 * on the list.
 */
export const GalleriesDoor = ({ address, go }: ToolProps) => {
  useEffect(() => {
    if (address === CLIENT_PAGE) return go(GALLERIES_PLACE.screen);
    keepPlace(GALLERIES_PLACE);
    return site.show(CLIENT_PAGE);
  }, [address, go]);
  return <output className="quiet">{W.opening}</output>;
};

/** The Client galleries row's editor. */
export const Galleries = ({ inner }: Partial<EditorProps>) => {
  // In the panel, its Back steps back here: from a row of a gallery's page to the gallery, from a
  // gallery to the list. Drawn alone, each screen has its own Back.
  const [rowBack, setRowBack] = useState<{ readonly back: () => void; readonly title: string }>();
  const list = useRead(() => media<AlbumList>("/albums", undefined), "galleries");
  const [view, setView] = useState<View>(() => {
    const shown = shownGallery();
    return shown ? { name: "one", id: shown } : { name: "list" };
  });
  const galleries = (list.value?.albums ?? []).filter((a) => a.kind === "gallery");
  // What the last step said, on the list: that a gallery was deleted.
  const [said, setSaid, saidAt] = useSaid();
  const rowOf = (id: string): AlbumRow | undefined => galleries.find((g) => g.id === pathOf(id));
  const toList = useCallback((): void => {
    sessionStorage.removeItem(SHOWN_KEY);
    setRowBack(undefined);
    setView({ name: "list" });
  }, []);
  const onRow = useCallback(
    (back: (() => void) | undefined, title: string) => setRowBack(back && { back, title }),
    [],
  );
  const oneOpen = view.name === "one";
  // Back from the photos to the gallery: the list is read again, for what Send changed.
  const photosId = view.name === "photos" ? view.id : undefined;
  const again = list.again;
  const backToOne = useCallback(() => {
    again();
    if (photosId !== undefined) setView({ name: "one", id: photosId });
  }, [again, photosId]);
  useEffect(() => {
    if (!inner) return;
    // The photos set the panel's Back themselves.
    if (photosId !== undefined) return;
    if (view.name === "new") inner({ to: W.galleries, back: toList });
    else if (!oneOpen) inner(undefined);
    else if (rowBack) inner({ to: rowBack.title, back: rowBack.back });
    else inner({ to: W.galleries, back: toList });
  }, [inner, oneOpen, rowBack, toList, photosId, view.name]);
  useEffect(() => () => inner?.(undefined), [inner]);
  // A gallery open, or its photos: the foot's Publish is its Send, which opens the photos at Send.
  const openId = view.name === "one" || view.name === "photos" ? view.id : undefined;
  const [titled, setTitled] = useState<{ readonly id: string; readonly title: string }>();
  const shownId = view.name === "one" ? view.id : undefined;
  const onTitle = useCallback(
    (title: string) => {
      if (shownId !== undefined) setTitled({ id: shownId, title });
    },
    [shownId],
  );
  const openTitle =
    openId === undefined
      ? ""
      : titled?.id === openId
        ? titled.title
        : (rowOf(openId)?.title ?? openId);
  useEffect(() => {
    if (openId === undefined) return undefined;
    setPublishAs({
      label: PICTURE_WORDS.send,
      go: () => {
        keepPictures(pathOf(openId), (k) => ({ ...k, view: { name: "work" }, stage: "publish" }));
        setView({ name: "photos", id: openId, title: openTitle });
      },
    });
    return () => setPublishAs(undefined);
  }, [openId, openTitle]);

  if (list.error) return <p role="alert">{W.unread(list.error)}</p>;
  if (!list.value) return <p className="quiet">{W.reading}</p>;
  if (view.name === "new")
    return (
      <New
        inPanel={inner !== undefined}
        onBack={toList}
        onMade={(id) => {
          list.again();
          setView({ name: "one", id });
        }}
      />
    );
  if (view.name === "photos")
    return <Photos id={view.id} title={view.title} onBack={backToOne} inner={inner} />;
  if (view.name === "one")
    return (
      <One
        key={view.id}
        row={rowOf(view.id)}
        reading={list.pending}
        inPanel={inner !== undefined}
        onRow={onRow}
        onBack={toList}
        onPhotos={(title) => setView({ name: "photos", id: view.id, title })}
        onTitle={onTitle}
        onGone={() => {
          setSaid(W.deleted(rowOf(view.id)?.title ?? view.id));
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
      {said ? <Said key={saidAt} text={said} /> : null}
    </section>
  );
};
