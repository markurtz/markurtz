// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Pictures row: the page's pictures in a grid, each with where it stands, and the screens it
 * steps into. A picture opens its details (alt text, caption, tags, its place, Set as cover, Take
 * off the page); picked together, several take one edit; Add pictures attaches a folder; Stage
 * makes the web copies on this machine, which Publish uploads.
 *
 * Words and tags belong to the picture's own files, the photographer's originals, so an edit to
 * them waits: the edits pile up in the panel (and survive the site's reloads), and Save edits
 * shows what each file gains before one press writes them all. Stage then carries them into the
 * page's media.yaml. A cover is the page's, so it is written into page.yaml at once. Taking a
 * picture off the page puts its file on its folder's skip list, so the next Stage takes it off;
 * Put back takes it off that list.
 *
 * Each screen gives the focus somewhere sensible as it opens and closes, and Escape steps back
 * to the grid before it reaches the panel.
 *
 * @module
 */

import {
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { pathOfFolder } from "@markurtz/media-contract/records";
import type { AlbumMedia, Change, Picture } from "../../app/albums/types.ts";
import type { Attached, Local } from "../../app/albums/local.ts";
import type { AlbumSync } from "../../app/sync/plan.ts";
import { MEDIA_API, readJson } from "./api.ts";
import type { EditorProps } from "./registry.ts";
import { Inside, type InsideChange, OldMove } from "./folders.tsx";
import { IncludeField } from "./include.tsx";
import { Places } from "./places/Places.tsx";
import { factWords, INCLUDE_WORDS as INCLUDE, PICTURE_WORDS as W, PLACE_WORDS } from "./words.ts";

/** What the grid shows. */
export type Filter = "all" | "alt" | "draft" | "waiting" | "off";

/** The filters, in order. */
const FILTERS: readonly Filter[] = ["all", "alt", "draft", "waiting", "off"];

/** Where the row stands: the grid, a picture's details, Add pictures, Stage's or Save's look. */
type View =
  | { readonly name: "grid" }
  | { readonly name: "one"; readonly id: string }
  | { readonly name: "add" }
  | { readonly name: "stage" }
  | { readonly name: "save" }
  | { readonly name: "places" };

/** A media route's answer, or its reason as an error. */
export const media = <T,>(path: string, body?: unknown, method = "POST"): Promise<T> =>
  readJson<T>(
    path,
    body === undefined ? undefined : { method, body: JSON.stringify(body) },
    MEDIA_API,
  );

/** A picture's file number on the site, if it has one there. */
export const numberOf = (p: Picture): number | undefined => {
  const n = Number(p.cloud?.ref.entry);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** A picture's name, as its tile and details say it. */
export const nameOf = (p: Picture): string =>
  p.stack?.files[0]?.name ?? p.cloud?.name ?? p.id.slice(p.id.lastIndexOf("#") + 1);

/** Whether a picture is off the page: its file is on its folder's skip list. */
const isOff = (p: Picture): boolean => p.outOf === "skip";

/**
 * What a picture's tile says of it, in words, most pressing first.
 *
 * @param wantsAlt Whether its page asks for alt text: a client gallery's photos go without.
 */
export const statesOf = (p: Picture, covers: readonly number[], wantsAlt = true): string[] => [
  ...(isOff(p) ? [W.off] : []),
  ...(p.mark ? [W.mark[p.mark]] : []),
  ...(p.cloud?.draft ? [W.draft] : []),
  ...(wantsAlt && !p.facts.alt ? [W.noAlt] : []),
  ...(p.where === "local" && !p.mark ? [W.here] : []),
  ...(p.where === "cloud" ? [W.cloudOnly] : []),
  ...(numberOf(p) !== undefined && covers.includes(numberOf(p) as number) ? [W.cover] : []),
];

/** Whether a picture passes a filter. */
export const passes = (p: Picture, filter: Filter): boolean => {
  if (filter === "alt") return !p.facts.alt;
  if (filter === "draft") return p.cloud?.draft === true;
  if (filter === "waiting") return p.mark !== undefined;
  if (filter === "off") return isOff(p);
  return true;
};

/** A picture's thumbnail: its own file's, else the site's copy. */
const thumbOf = (p: Picture): string | undefined => {
  const file = p.stack?.files[0]?.file;
  if (file) return `${MEDIA_API}/thumb?${new URLSearchParams({ file, size: "thumb" })}`;
  return p.cloud
    ? `${MEDIA_API}/albums/thumb?${new URLSearchParams({ album: p.cloud.ref.album, entry: p.cloud.ref.entry })}`
    : undefined;
};

/** A picture's image: its thumbnail over its blurred preview, which stays if the thumbnail can't load. */
const Thumb = ({
  picture,
  className,
}: {
  readonly picture: Picture;
  readonly className: string;
}) => {
  const src = thumbOf(picture);
  const preview = picture.cloud?.preview;
  const [failed, setFailed] = useState(false);
  return (
    <span
      className={className}
      style={preview ? { backgroundImage: `url("${preview}")` } : undefined}
    >
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : null}
    </span>
  );
};

/** The album a page is: its page path, the folder less a post's month; Home's is `home`. */
export const albumOf = (folder: string): string => pathOfFolder(folder);

/** Where client galleries are, by their addresses. */
const GALLERIES = "studio/clients/";

/** A picture's copy on the site, for a picture with no files here. */
interface CloudRef {
  readonly album: string;
  readonly entry: string;
}

/**
 * One edit to some pictures: to their files, as the media routes take it, and to the site's
 * copies of those with no folder here, which Save edits writes on the site instead.
 */
interface FileEdit {
  readonly files: readonly string[];
  readonly cloud?: readonly CloudRef[];
  readonly set?: Readonly<Record<string, string>>;
  readonly clear?: readonly string[];
  readonly add?: readonly string[];
  readonly remove?: readonly string[];
}

/** A text's edit for some files: set, or cleared when empty. */
const textEdit = (files: readonly string[], fact: string, value: string): FileEdit =>
  value.trim() ? { files, set: { [fact]: value.trim() } } : { files, clear: [fact] };

/** An edit waiting for Save edits: its words, and what it does to which files. */
export interface Held {
  readonly title: string;
  readonly edit: FileEdit;
  /** For an edit made on the site while its folder was away: its id in the album's waiting list. */
  readonly waiting?: string;
}

/** The tag groups a cloud edit sets whole, which go into files as tags added and taken away. */
const WHOLE_TAGS = new Set(["who", "what", "scene"]);

/**
 * An edit made on the site while its picture's folder was away, as an edit of the picture's files
 * now it is here: each fact set, a fact emptied cleared, and a tag group's new list the tags added
 * and taken away from the files' own.
 */
export const heldOfWaiting = (change: Change, picture: Picture): Held => {
  const files = picture.stack?.files.map((f) => f.file) ?? [];
  const set: Record<string, string> = {};
  const clear: string[] = [];
  const add: string[] = [];
  const remove: string[] = [];
  for (const [fact, value] of Object.entries(change.set)) {
    if (WHOLE_TAGS.has(fact)) {
      const now = new Set((value as readonly string[] | undefined) ?? []);
      const had = new Set(
        ((picture.facts as unknown as Record<string, readonly string[] | undefined>)[fact] ??
          []) as readonly string[],
      );
      for (const t of now) if (!had.has(t)) add.push(`${fact}|${t}`);
      for (const t of had) if (!now.has(t)) remove.push(`${fact}|${t}`);
    } else if (value === undefined || value === null || value === "") clear.push(fact);
    else set[fact] = String(value);
  }
  return {
    title: change.title,
    waiting: change.id,
    edit: {
      files,
      ...(Object.keys(set).length ? { set } : {}),
      ...(clear.length ? { clear } : {}),
      ...(add.length ? { add } : {}),
      ...(remove.length ? { remove } : {}),
    },
  };
};

/** The picture here a waiting edit is for: one whose site copy it names, with its files here. */
const waitingFor = (change: Change, pictures: readonly Picture[]): Picture | undefined => {
  const ref = change.targets[0]?.ref.cloud;
  return ref
    ? pictures.find(
        (p) =>
          p.stack !== undefined &&
          p.cloud?.ref.album === ref.album &&
          p.cloud.ref.entry === ref.entry,
      )
    : undefined;
};

/** Takes edits off the album's waiting list: written into the files now, or discarded. */
const dropWaiting = async (album: string, held: readonly Held[]): Promise<void> => {
  const ids = held.flatMap((h) => (h.waiting ? [h.waiting] : []));
  if (ids.length) await media<unknown>("/cloud-edit/waiting/drop", { album, ids });
};

/**
 * What the row keeps over the site's reloads, by album: where it stood, what it said last, and
 * the edits waiting for Save edits. A reload follows each write of a page file.
 */
interface Kept {
  readonly view: View;
  readonly said?: string | undefined;
  readonly held: readonly Held[];
}

const KEPT = "manage.pictures.";
const keptListeners = new Set<() => void>();
const keptCache = new Map<string, Kept>();

/** What the row kept for an album, or a fresh grid. */
const keptOf = (album: string): Kept => {
  const cached = keptCache.get(album);
  if (cached) return cached;
  let kept: Kept = { view: { name: "grid" }, held: [] };
  try {
    const raw = sessionStorage.getItem(KEPT + album);
    if (raw) kept = JSON.parse(raw) as Kept;
  } catch {
    // Storage that can't be read keeps nothing: the grid, fresh.
  }
  keptCache.set(album, kept);
  return kept;
};

/** Keeps a change to what the row keeps for an album. */
const keep = (album: string, change: (k: Kept) => Kept): void => {
  const next = change(keptOf(album));
  keptCache.set(album, next);
  try {
    sessionStorage.setItem(KEPT + album, JSON.stringify(next));
  } catch {
    // Kept for this page's life alone.
  }
  for (const heard of keptListeners) heard();
};

/**
 * Forgets what every album's row kept, as a test starts afresh; `reload` keeps the stored part,
 * as a page load does.
 */
export const forgetKept = (reload = false): void => {
  keptCache.clear();
  if (reload) return;
  try {
    sessionStorage.clear();
  } catch {
    // Nothing kept there.
  }
};

/** What the row keeps for an album, followed as it changes. */
const useKept = (album: string): Kept =>
  useSyncExternalStore(
    (heard) => {
      keptListeners.add(heard);
      return () => keptListeners.delete(heard);
    },
    () => keptOf(album),
  );

/** Whether an album's grid shows, rather than one of its screens (a picture, Send). */
export const useOnGrid = (album: string): boolean => useKept(album).view.name === "grid";

/** A picture's facts with the edits waiting applied, as its details show them. */
export const withHeld = (p: Picture, held: readonly Held[]): Picture => {
  const files = new Set(p.stack?.files.map((f) => f.file) ?? []);
  const ref = p.stack ? undefined : p.cloud?.ref;
  const mine = (edit: FileEdit): boolean =>
    edit.files.some((f) => files.has(f)) ||
    (ref !== undefined &&
      (edit.cloud ?? []).some((c) => c.album === ref.album && c.entry === ref.entry));
  let facts = p.facts;
  for (const { edit } of held) {
    if (!mine(edit)) continue;
    const next: Record<string, unknown> = { ...facts };
    for (const [k, v] of Object.entries(edit.set ?? {})) next[k] = v;
    for (const k of edit.clear ?? []) delete next[k];
    for (const tag of [...(edit.add ?? []), ...(edit.remove ?? [])]) {
      const [g, ...rest] = tag.split("|");
      const name = rest.join("|");
      const list = (next[g as string] as readonly string[] | undefined) ?? [];
      next[g as string] = edit.add?.includes(tag)
        ? [...list.filter((t) => t !== name), name]
        : list.filter((t) => t !== name);
    }
    facts = next as unknown as Picture["facts"];
  }
  return facts === p.facts ? p : { ...p, facts };
};

/** The covers once a picture is set as the cover, added to them, taken off, or shown first. */
export const coversWith = (
  covers: readonly number[],
  n: number,
  how: "only" | "add" | "off" | "first",
): number[] => {
  const others = covers.filter((c) => c !== n);
  if (how === "only") return [n];
  if (how === "add") return [...others, n];
  if (how === "first") return [n, ...others];
  return others;
};

/** The local settings with a picture's files on, or off, their folder's skip list. */
export const skipped = (
  local: Local,
  album: string,
  files: readonly string[],
  off: boolean,
): Local => {
  const folders = local.albums[album] ?? [];
  return {
    ...local,
    albums: {
      ...local.albums,
      [album]: folders.map((f) => {
        const names = files
          .filter((file) => file.startsWith(`${f.path}/`))
          .map((file) => file.slice(f.path.length + 1));
        if (!names.length) return f;
        const skip = new Set(f.skip);
        for (const name of names) {
          if (off) skip.add(name);
          else skip.delete(name);
        }
        return Object.assign({}, f, { skip: [...skip].toSorted() });
      }),
    },
  };
};

/** Changes the local settings, over the version read. */
export const changeLocal = async (change: (local: Local) => Local): Promise<void> => {
  const { local, stamp } = await media<{ local: Local; stamp: string }>("/local", undefined);
  await media<unknown>("/local", { local: change(local), stamp }, "PUT");
};

/** The page's pictures, read again on each write. */
const usePictures = (
  album: string,
  changed: string,
): {
  readonly media: AlbumMedia | undefined;
  readonly error: string | undefined;
  readonly again: () => void;
} => {
  const [state, setState] = useState<{ media?: AlbumMedia; error?: string }>({});
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    readJson<AlbumMedia>(
      `/albums/media?${new URLSearchParams({ id: album })}`,
      undefined,
      MEDIA_API,
    )
      .then((got) => live && setState({ media: got }))
      .catch((error: unknown) => live && setState({ error: (error as Error).message }));
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- read again on each write
  }, [album, changed, asked]);
  return { media: state.media, error: state.error, again: () => setAsked((n) => n + 1) };
};

/** A text box that wraps, whose edit is handed on when it is left. */
const Field = ({
  label,
  value,
  rows,
  onSave,
}: {
  readonly label: string;
  readonly value: string;
  readonly rows: number;
  readonly onSave: (value: string) => void;
}) => {
  const id = useId();
  const [text, setText] = useState(value);
  const [was, setWas] = useState(value);
  if (value !== was) {
    setWas(value);
    setText(value);
  }
  const leave = (): void => {
    if (text !== value) onSave(text);
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        rows={rows}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={leave}
      />
    </div>
  );
};

/** The groups of tags a picture has, by their names in its files. */
const TAG_GROUPS = ["who", "what", "scene"] as const;

/** A picture's tags, each group in a list with Remove, and one field to add to it. */
const Tags = ({
  picture,
  onChange,
}: {
  readonly picture: Picture;
  readonly onChange: (edit: Pick<FileEdit, "add" | "remove">, title: string) => void;
}) => {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [group, setGroup] = useState<(typeof TAG_GROUPS)[number]>("what");
  const [text, setText] = useState("");
  const tags = TAG_GROUPS.flatMap((g) => picture.facts[g].map((t) => ({ g, t })));
  const add = (): void => {
    const tag = text.trim();
    if (!tag) return;
    setText("");
    onChange({ add: [`${group}|${tag}`] }, W.tagAdded(tag));
  };
  return (
    <section className="pic-tags" aria-labelledby={`${id}-h`}>
      <h4 id={`${id}-h`} className="live-head">
        {W.tags}
      </h4>
      {tags.length ? (
        <ul className="live-lines">
          {tags.map(({ g, t }) => (
            <li key={`${g}|${t}`} className="live-line">
              <span>
                {W.group[g]}: {t.split("|").at(-1)}
              </span>
              <button
                type="button"
                className="action"
                aria-label={W.removeTag(t.split("|").at(-1) as string)}
                onClick={() => {
                  onChange({ remove: [`${g}|${t}`] }, W.tagRemoved(t.split("|").at(-1) as string));
                  // Its button goes: the focus waits in the field for the next tag.
                  input.current?.focus();
                }}
              >
                {W.remove}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet">{W.noTags}</p>
      )}
      <div className="pic-add-tag">
        <label htmlFor={`${id}-g`} className="vh">
          {W.tagGroup}
        </label>
        <select
          id={`${id}-g`}
          value={group}
          onChange={(e) => setGroup(e.target.value as typeof group)}
        >
          {TAG_GROUPS.map((g) => (
            <option key={g} value={g}>
              {W.group[g]}
            </option>
          ))}
        </select>
        <label htmlFor={`${id}-t`} className="vh">
          {W.newTag}
        </label>
        <input
          id={`${id}-t`}
          ref={input}
          value={text}
          placeholder={W.newTag}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter that ends a word being composed (Japanese, Chinese) picks the word, not adds it.
            if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) add();
          }}
        />
        <button type="button" className="action" onClick={add}>
          {W.add}
        </button>
      </div>
    </section>
  );
};

/** A picture's place, in words, with a map of it where it has a position. */
const Place = ({ picture }: { readonly picture: Picture }) => {
  const { town, state, country, lat, lon } = picture.facts;
  const words = [town, state, country].filter(Boolean).join(", ");
  return (
    <section className="pic-place">
      <h4 className="live-head">{W.place}</h4>
      <p>{words || W.noPlace}</p>
      {lat !== undefined && lon !== undefined ? (
        <a
          className="action"
          href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=12/${lat}/${lon}`}
          target="_blank"
          rel="noreferrer"
        >
          {W.map}
        </a>
      ) : null}
    </section>
  );
};

/**
 * A screen of the row: its heading takes the focus as it opens, and Escape inside it steps back
 * to the grid, never reaching the panel (which would leave Pictures).
 */
export const useScreen = (onBack: () => void): RefObject<HTMLHeadingElement | null> => {
  const heading = useRef<HTMLHeadingElement>(null);
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });
  useEffect(() => {
    const h = heading.current;
    h?.focus({ preventScroll: false });
    const section = h?.closest("section");
    const escape = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      back.current();
    };
    section?.addEventListener("keydown", escape);
    return () => section?.removeEventListener("keydown", escape);
  }, []);
  return heading;
};

/** One picture's details. */
const Details = ({
  picture,
  covers,
  wantsAlt,
  onBack,
  onFiles,
  onCover,
  onOff,
  busy,
}: {
  readonly picture: Picture;
  readonly covers: readonly number[];
  /** Whether its page asks for alt text: a client gallery's photos go without. */
  readonly wantsAlt: boolean;
  readonly onBack: () => void;
  readonly onFiles: (title: string, edit: Omit<FileEdit, "files">) => void;
  /** Sets the page's covers; none for a client gallery, whose cover is in gallery.yaml. */
  readonly onCover: ((covers: number[]) => void) | undefined;
  readonly onOff: (off: boolean) => void;
  readonly busy: boolean;
}) => {
  const n = numberOf(picture);
  const files = picture.stack?.files.map((f) => f.file) ?? [];
  const film = picture.stack?.files.find((f) => f.kind === "video")?.file;
  // A client gallery's photo with no folder here: its gallery keeps only tags, the town and time.
  const galleryOnly = !files.length && picture.cloud?.ref.album.startsWith(GALLERIES) === true;
  const name = nameOf(picture);
  const heading = useScreen(onBack);
  const hid = useId();
  const cover = (how: Parameters<typeof coversWith>[2]) => () => {
    if (!busy && n !== undefined) onCover?.(coversWith(covers, n, how));
  };
  return (
    <section className="pic-one" aria-labelledby={hid}>
      <h3 id={hid} className="live-head pic-name" tabIndex={-1} ref={heading}>
        {W.detailsOf(name)}
      </h3>
      {film ? (
        // A film plays from its own file, its thumbnail the still before it starts. It is Mark's
        // own footage, looked at before its words are written: it has no captions to give.
        // oxlint-disable-next-line jsx-a11y/media-has-caption -- see above
        <video
          className="pic-big pic-film"
          controls
          preload="metadata"
          src={`${MEDIA_API}/film?${new URLSearchParams({ file: film })}`}
          poster={thumbOf(picture)}
          aria-label={W.filmOf(name)}
        />
      ) : (
        <Thumb picture={picture} className="pic-big" />
      )}
      <p className="quiet">{[name, ...statesOf(picture, covers, wantsAlt)].join(" · ")}</p>
      {files.length ? null : (
        <p className="quiet">{galleryOnly ? W.onGalleryOnly : W.onSiteOnly}</p>
      )}
      {galleryOnly ? null : (
        <>
          <Field
            label={W.alt}
            rows={2}
            value={picture.facts.alt ?? ""}
            onSave={(v) => onFiles(W.altOf(name), textEdit([], "alt", v))}
          />
          <Field
            label={W.caption}
            rows={3}
            value={picture.facts.caption ?? ""}
            onSave={(v) => onFiles(W.captionOf(name), textEdit([], "caption", v))}
          />
        </>
      )}
      <Tags picture={picture} onChange={(edit, title) => onFiles(title, edit)} />
      <Place picture={picture} />
      <div className="pic-actions">
        {onCover && n !== undefined && !covers.includes(n) ? (
          <>
            <button type="button" className="action" aria-disabled={busy} onClick={cover("only")}>
              {covers.length ? W.makeCover : W.setCover}
            </button>
            {covers.length ? (
              <button type="button" className="action" aria-disabled={busy} onClick={cover("add")}>
                {W.addCover}
              </button>
            ) : null}
          </>
        ) : null}
        {onCover && n !== undefined && covers.includes(n) ? (
          <>
            {covers[0] !== n ? (
              <button
                type="button"
                className="action"
                aria-disabled={busy}
                onClick={cover("first")}
              >
                {W.firstCover}
              </button>
            ) : null}
            <button type="button" className="action" aria-disabled={busy} onClick={cover("off")}>
              {covers.length > 1 ? W.offSlideshow : W.unCover}
            </button>
          </>
        ) : null}
        {files.length ? (
          <button
            type="button"
            className="action"
            data-danger={isOff(picture) ? undefined : true}
            aria-disabled={busy}
            onClick={() => {
              if (!busy) onOff(!isOff(picture));
            }}
          >
            {isOff(picture) ? W.putBack : W.takeOff}
          </button>
        ) : null}
      </div>
    </section>
  );
};

/** Several pictures picked: one edit for all of them. */
const Picked = ({
  count,
  onFiles,
  onClear,
  busy,
}: {
  readonly count: number;
  readonly onFiles: (title: string, edit: Omit<FileEdit, "files">) => void;
  readonly onClear: () => void;
  readonly busy: boolean;
}) => {
  const id = useId();
  const [alt, setAlt] = useState("");
  const [tag, setTag] = useState("");
  return (
    <section className="pic-picked" aria-labelledby={`${id}-h`}>
      <h4 id={`${id}-h`} className="live-head">
        {W.picked(count)}
      </h4>
      <div className="field">
        <label htmlFor={`${id}-a`}>{W.altAll}</label>
        <input id={`${id}-a`} value={alt} onChange={(e) => setAlt(e.target.value)} />
        <button
          type="button"
          className="action"
          disabled={busy || !alt.trim()}
          onClick={() => {
            onFiles(W.altAllDone(count), { set: { alt: alt.trim() } });
            setAlt("");
          }}
        >
          {W.apply}
        </button>
      </div>
      <div className="field">
        <label htmlFor={`${id}-t`}>{W.tagAll}</label>
        <input id={`${id}-t`} value={tag} onChange={(e) => setTag(e.target.value)} />
        <button
          type="button"
          className="action"
          disabled={busy || !tag.trim()}
          onClick={() => {
            onFiles(W.tagAdded(tag.trim()), { add: [`what|${tag.trim()}`] });
            setTag("");
          }}
        >
          {W.apply}
        </button>
      </div>
      <button type="button" className="action" onClick={onClear}>
        {W.unpick}
      </button>
    </section>
  );
};

/** Add pictures: the folders of this machine's attached to the page, and one more picked. */
const Add = ({
  album,
  onBack,
  onDone,
}: {
  readonly album: string;
  readonly onBack: () => void;
  readonly onDone: (said?: string) => void;
}) => {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [folders, setFolders] = useState<readonly Attached[]>();
  const [waits, setWaits] = useState<readonly string[] | null>(null);
  // The page's Include rule, and the site's default it takes when it sets none.
  const [rule, setRule] = useState<{
    gallery: boolean;
    recorded?: boolean;
    site?: string;
    select?: string;
  }>();
  // The folder whose settings are open, by its path.
  const [open, setOpen] = useState<string>();
  const heading = useScreen(onBack);
  const pickButton = useRef<HTMLButtonElement>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    media<{ local: Local; waits?: readonly string[] | null }>("/local", undefined)
      .then(({ local, waits: old }) => {
        if (!live) return undefined;
        setFolders(local.albums[album] ?? []);
        setWaits(old ?? null);
        return undefined;
      })
      .catch((e: unknown) => live && setError((e as Error).message));
    media<{ gallery: boolean; site?: string; select?: string }>(
      `/albums/rule?${new URLSearchParams({ id: album })}`,
      undefined,
    )
      .then((r) => live && setRule(r))
      .catch((e: unknown) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- read again after a change
  }, [album, asked]);
  /** Runs a change of the settings in use, then reads the folders again. */
  /** Makes one change, says so once it is made, and answers whether it was. */
  const changing = async (change: () => Promise<boolean>, said: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError(undefined);
    try {
      if (!(await change())) return false;
      onDone(said);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
      setAsked((n) => n + 1);
    }
  };
  const pick = () =>
    changing(async () => {
      const { paths } = await media<{ paths: string[] }>("/pick-folders", {});
      if (!paths.length) return false;
      await changeLocal((local) => ({
        ...local,
        albums: {
          ...local.albums,
          [album]: [
            ...(local.albums[album] ?? []),
            ...paths
              .filter((path) => !(local.albums[album] ?? []).some((f) => f.path === path))
              .map((path) => ({ path, skip: [] })),
          ],
        },
      }));
      return true;
    }, W.attached);
  const detach = (path: string) =>
    changing(async () => {
      await changeLocal((local) => ({
        ...local,
        albums: {
          ...local.albums,
          [album]: (local.albums[album] ?? []).filter((f) => f.path !== path),
        },
      }));
      // Its button goes: the focus waits on Pick a folder.
      pickButton.current?.focus();
      return true;
    }, W.detached(path));
  /** Sets the page's own rule in its record, or takes it off for the site's default. */
  const setPageRule = (next: string | undefined) =>
    changing(async () => {
      const look = await media<{ id: string }>("/albums/details", {
        id: album,
        set: { select: next ?? "default" },
      });
      await media<unknown>(`/cloud/${look.id}/run`, {});
      return true;
    }, INCLUDE.savedPage(next));
  /** Sets a folder's own rule over the page's, or takes it off. */
  const setFolderRule = (path: string, next: string | undefined) =>
    changing(
      async () => {
        await changeLocal((local) => ({
          ...local,
          albums: {
            ...local.albums,
            [album]: (local.albums[album] ?? []).map((f) => {
              if (f.path !== path) return f;
              const { select: _s, ...rest } = f;
              return next === undefined ? rest : Object.assign(rest, { select: next });
            }),
          },
        }));
        return true;
      },
      INCLUDE.savedFolder(path, next),
    );
  const setInside = (path: string, change: InsideChange) =>
    changing(async () => {
      await changeLocal((local) => ({
        ...local,
        albums: {
          ...local.albums,
          [album]: (local.albums[album] ?? []).map((f) => {
            if (f.path !== path) return f;
            const { subfolders: _s, skipFolders: _k, ...rest } = f;
            return Object.assign(
              rest,
              change.subfolders === false ? { subfolders: false } : {},
              change.skipFolders?.length ? { skipFolders: [...change.skipFolders] } : {},
            );
          }),
        },
      }));
      return true;
    }, W.insideSaved);
  const hid = useId();
  return (
    <section className="pic-add" aria-labelledby={hid}>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {W.addPictures}
      </h3>
      <p>{W.addHow}</p>
      {rule && !rule.gallery && !rule.recorded ? (
        <p className="quiet">{INCLUDE.unrecorded(rule.site as string)}</p>
      ) : null}
      {rule && !rule.gallery && rule.recorded ? (
        <IncludeField
          page
          rule={rule.select}
          above={rule.site}
          busy={busy}
          onChange={setPageRule}
        />
      ) : null}
      {waits?.length ? (
        <OldMove
          waits={waits}
          onMoved={(said) => {
            onDone(said);
            setAsked((n) => n + 1);
          }}
        />
      ) : null}
      {folders === undefined ? null : folders.length ? (
        <ul className="live-lines" aria-label={W.folders}>
          {folders.map(({ path: f, ...settings }) => (
            <li key={f} className="live-line pic-folder">
              <span className="pic-path">{f}</span>
              <button
                type="button"
                className="action"
                aria-expanded={open === f}
                aria-label={W.insideFor(f)}
                onClick={() => setOpen(open === f ? undefined : f)}
              >
                {W.inside}
              </button>
              <button
                type="button"
                className="action"
                aria-label={W.detachOf(f)}
                aria-disabled={busy}
                onClick={() => void detach(f)}
              >
                {W.detach}
              </button>
              {open === f ? (
                <IncludeField
                  rule={settings.select}
                  above={rule?.gallery ? INCLUDE.kinds.every : (rule?.select ?? rule?.site)}
                  busy={busy}
                  onChange={(next) => setFolderRule(f, next)}
                />
              ) : null}
              {open === f ? (
                <Inside
                  folder={{ path: f, ...settings }}
                  busy={busy}
                  onChange={(change) => void setInside(f, change)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet">{W.noFolders}</p>
      )}
      <button
        type="button"
        className="action"
        data-primary
        ref={pickButton}
        aria-disabled={busy}
        onClick={() => void pick()}
      >
        {W.pickFolder}
      </button>
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};

/** Whether a picture's line goes in a Stage: nothing holds it back. */
const going = (l: AlbumSync["send"][number]): boolean => !l.held?.length;

/** What a Stage would do, in counts: the pictures it adds, changes and takes off. */
export const countsOf = (sync: AlbumSync) => ({
  add: sync.send.filter(going).length,
  change: sync.update.filter(going).length,
  off: sync.remove.length,
});

/** The pictures a Stage leaves out, and why, by their names. */
export const heldOf = (sync: AlbumSync): { name: string; why: string }[] =>
  [...sync.send, ...sync.update].flatMap((l) =>
    l.held?.length ? [{ name: l.name, why: l.held.join(", ") }] : [],
  );

/** A stored tag (`scene|Harbor`) as the panel words it: `Scene: Harbor`. */
const tagWords = (tag: string): string => {
  const [g = "", ...rest] = tag.split("|");
  const group = (W.group as Readonly<Record<string, string>>)[g] ?? g;
  return rest.length ? `${group}: ${rest.join("|")}` : tag;
};

/** What a Stage changes beyond the pictures: new labels, Toolkit's gear, the page's facts. */
export const besidesOf = (sync: AlbumSync): string[] =>
  sync.parts.flatMap((part) => {
    if (!("newTags" in part)) return [];
    const facts = Object.entries(part.albumFacts ?? {});
    return [
      ...(part.newTags.length ? [W.newTags(part.newTags.map(tagWords))] : []),
      ...part.newGear.map(W.newGear),
      ...(facts.length
        ? [W.pageFacts(facts.map(([k, v]) => (v === null ? `${k} cleared` : `${k}: ${v}`)))]
        : []),
    ];
  });

/**
 * Stage: what the next copies are, looked at first, then made on this machine. For a client
 * gallery it is Send: its photos go straight to the client bucket, as they always have.
 */
const Stage = ({
  album,
  send,
  noAlt,
  onBack,
  onDone,
}: {
  readonly album: string;
  readonly send: boolean;
  /** How many of the pictures waiting have no alt text: drafts, if they go. */
  readonly noAlt: number;
  readonly onBack: () => void;
  readonly onDone: (said: string) => void;
}) => {
  const [look, setLook] = useState<{ id: string; sync: AlbumSync } | { error: string }>();
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState(false);
  const heading = useScreen(onBack);
  const hid = useId();
  useEffect(() => {
    let live = true;
    media<{ id: string; sync: AlbumSync }>("/album-sync/preview", {
      album,
      ...(drafts ? { allowGaps: true } : {}),
    })
      .then((got) => live && setLook(got))
      .catch((e: unknown) => live && setLook({ error: (e as Error).message }));
    return () => {
      live = false;
    };
  }, [album, drafts]);
  const counts = look && "sync" in look ? countsOf(look.sync) : undefined;
  const run = async (id: string): Promise<void> => {
    if (busy || !counts) return;
    setBusy(true);
    try {
      await media<unknown>(`/cloud/${id}/run`, {});
      onDone(send ? W.sent : W.stagedSays(counts, drafts ? noAlt : 0));
    } catch (e) {
      setLook({ error: (e as Error).message });
      setBusy(false);
    }
  };
  const held = look && "sync" in look ? heldOf(look.sync) : [];
  const besides = look && "sync" in look ? besidesOf(look.sync) : [];
  return (
    <section className="pic-stage" aria-labelledby={hid} aria-busy={busy || look === undefined}>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {send ? W.send : W.stage}
      </h3>
      {look === undefined ? <p className="quiet">{W.looking}</p> : null}
      {look && "error" in look ? <p role="alert">{look.error}</p> : null}
      {counts && look && "id" in look ? (
        <>
          <p>{send ? W.sendSays(counts) : W.stageSays(counts)}</p>
          {held.length ? (
            <>
              <p>{W.heldOut(held.length)}</p>
              <ul className="checks" aria-label={W.heldOut(held.length)}>
                {held.map((h) => (
                  <li key={h.name}>{`${h.name}: ${h.why}`}</li>
                ))}
              </ul>
            </>
          ) : null}
          {held.length || drafts ? (
            <label className="pic-check">
              <input
                type="checkbox"
                checked={drafts}
                onChange={(e) => {
                  setLook(undefined);
                  setDrafts(e.target.checked);
                }}
              />
              {W.asDrafts}
            </label>
          ) : null}
          {look.sync.parts.flatMap((part) =>
            "leftOut" in part && part.leftOut
              ? [
                  <p key={`${part.path}-left`} className="quiet">
                    {W.leftOut(part.leftOut, part.rule)}
                  </p>,
                ]
              : [],
          )}
          {besides.length ? (
            <>
              <p>{W.besides}</p>
              <ul className="checks" aria-label={W.besides}>
                {besides.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </>
          ) : null}
          {look.sync.parts.flatMap((part) =>
            "blocked" in part && part.blocked
              ? [
                  <p key={`${part.path}-blocked`} role="alert">
                    {String(part.blocked)}
                  </p>,
                ]
              : [],
          )}
          <p className="quiet">{send ? W.sendThen : W.stageThen}</p>
          <button
            type="button"
            className="action"
            data-primary
            disabled={counts.add + counts.change + counts.off === 0}
            aria-disabled={busy}
            onClick={() => void run(look.id)}
          >
            {busy ? (send ? W.sending : W.staging) : send ? W.sendNow : W.stageNow}
          </button>
        </>
      ) : null}
    </section>
  );
};

/** What Save edits would write into the photo files, as the media routes preview it. */
export interface Previewed {
  readonly id: string;
  readonly changes: readonly {
    readonly file: string;
    readonly field: string;
    readonly from?: unknown;
    readonly to?: unknown;
  }[];
  readonly conflicts?: readonly {
    readonly file: string;
    readonly fact: string;
    readonly values: readonly string[];
  }[];
}

/** A Save edits write's answer: the files written, and each one exiftool couldn't write. */
export interface WriteAnswer {
  readonly written: number;
  readonly failed: readonly { readonly file: string; readonly error: string }[];
}

/** Whether a write failed for a file: on it, or on its Lightroom sidecar. */
const failedFor = (file: string, failed: ReadonlySet<string>): boolean =>
  failed.has(file) ||
  failed.has(`${file}.xmp`) ||
  failed.has(`${file.replace(/\.[^./]*$/, "")}.xmp`);

/**
 * The held edits still waiting after a write: of each, the files that failed, and its pictures on
 * the site unless their edit ran. One with nothing left goes.
 */
export const heldAfter = (
  held: readonly Held[],
  failed: ReadonlySet<string>,
  cloudRan: boolean,
): Held[] =>
  held.flatMap((h) => {
    const files = h.edit.files.filter((f) => failedFor(f, failed));
    const cloud = cloudRan ? [] : (h.edit.cloud ?? []);
    if (!files.length && !cloud.length) return [];
    const { cloud: _c, ...edit } = h.edit;
    return [{ ...h, edit: cloud.length ? { ...edit, files, cloud } : { ...edit, files } }];
  });

/** A value in a Save edits preview, in words. */
export const shownValue = (v: unknown): string =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)
    ? W.nothing
    : Array.isArray(v)
      ? v.join(", ")
      : String(v);

/** Save edits: the edits waiting, previewed file by file, then written in one press. */
/** The site's preview of an edit to pictures it alone has. */
export interface CloudPreviewed {
  readonly id: string;
  readonly pictures: readonly {
    readonly entry: string;
    readonly name: string;
    readonly changes: readonly {
      readonly field: string;
      readonly from: string;
      readonly to: string;
    }[];
  }[];
}

/** The held edits to pictures the site alone has, as the cloud-edit routes take them. */
export const cloudChanges = (held: readonly Held[]) =>
  held.flatMap((h, i) =>
    h.edit.cloud?.length
      ? [
          {
            id: `held-${i}`,
            title: h.title,
            // A fact cleared is set empty: the site drops it.
            set: {
              ...h.edit.set,
              ...Object.fromEntries((h.edit.clear ?? []).map((f) => [f, ""])),
            },
            add: [...(h.edit.add ?? [])],
            remove: [...(h.edit.remove ?? [])],
            targets: h.edit.cloud.map((cloud) => ({ ref: { files: [], cloud }, was: {} })),
            source: "edit" as const,
          },
        ]
      : [],
  );

/**
 * Save edits: what the edits waiting write, looked at first. Edits to files go into them; edits
 * to pictures only the site has are written on the site, and into their files once attached.
 */
const Save = ({
  album,
  held,
  onBack,
  onDone,
  onHeld,
}: {
  readonly album: string;
  readonly held: readonly Held[];
  readonly onBack: () => void;
  readonly onDone: (said: string) => void;
  /** The edits still waiting, once a write has taken some off. */
  readonly onHeld: (left: readonly Held[]) => void;
}) => {
  const [look, setLook] = useState<
    { files?: Previewed; cloud?: CloudPreviewed } | { error: string }
  >();
  // The files a write couldn't write, and how many it did.
  const [failures, setFailures] = useState<{ failed: WriteAnswer["failed"]; written: number }>();
  const [busy, setBusy] = useState(false);
  const heading = useScreen(onBack);
  const hid = useId();
  // The edits as the screen opened: Save writes what it previewed.
  const asked = useRef({
    title: held.length === 1 ? (held[0] as Held).title : W.editsOf(held.length),
    // Each edit's files alone: the site's copies go to the cloud-edit routes.
    edits: held.flatMap(({ edit }) => {
      const { files, set, clear, add, remove } = edit;
      return files.length
        ? [
            {
              files,
              ...(set ? { set } : {}),
              ...(clear ? { clear } : {}),
              ...(add ? { add } : {}),
              ...(remove ? { remove } : {}),
            },
          ]
        : [];
    }),
    changes: cloudChanges(held),
  });
  useEffect(() => {
    let live = true;
    const { title, edits, changes } = asked.current;
    Promise.all([
      edits.length ? media<Previewed>("/edits", { title, edits }) : undefined,
      changes.length ? media<CloudPreviewed>("/cloud-edit/preview", { album, changes }) : undefined,
    ])
      .then(
        ([files, cloud]) =>
          live && setLook({ ...(files ? { files } : {}), ...(cloud ? { cloud } : {}) }),
      )
      .catch((e: unknown) => live && setLook({ error: (e as Error).message }));
    return () => {
      live = false;
    };
  }, [album]);
  const shown = look && !("error" in look) ? look : undefined;
  const files = shown?.files ? new Set(shown.files.changes.map((c) => c.file)).size : 0;
  const onSite = shown?.cloud?.pictures.length ?? 0;
  const write = async (): Promise<void> => {
    if (busy || !shown) return;
    setBusy(true);
    let left: readonly Held[] = held;
    let answer: WriteAnswer = { written: files, failed: [] };
    try {
      if (shown.files) {
        answer = await media<WriteAnswer>(`/previews/${shown.files.id}/write`, {});
        // What went into the files waits no more, whatever happens on the site next.
        left = heldAfter(held, new Set(answer.failed.map((f) => f.file)), false);
        onHeld(left);
      }
      if (shown.cloud) {
        await media<unknown>(`/cloud-edit/${shown.cloud.id}/run`, {});
        // Each edit left waits for its files alone: those are all that failed.
        left = heldAfter(left, new Set(left.flatMap((h) => h.edit.files)), true);
      }
      // An edit made on the site leaves its waiting list once its files hold it.
      const still = new Set(left.flatMap((h) => (h.waiting ? [h.waiting] : [])));
      await dropWaiting(
        album,
        held.filter((h) => !h.waiting || !still.has(h.waiting)),
      );
      if (answer.failed.length) {
        onHeld(left);
        setFailures({ failed: answer.failed, written: answer.written });
        setBusy(false);
        return;
      }
      onDone(onSite ? W.savedBoth(files, onSite) : W.savedSays(files));
    } catch (e) {
      setLook({ error: (e as Error).message });
      setBusy(false);
    }
  };
  const nothing = !shown?.files?.changes.length && !onSite;
  return (
    <section className="pic-stage" aria-labelledby={hid} aria-busy={busy || look === undefined}>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {W.saveEdits}
      </h3>
      {look === undefined ? <p className="quiet">{W.looking}</p> : null}
      {look && "error" in look ? <p role="alert">{look.error}</p> : null}
      {failures ? (
        <div role="alert">
          <p>{W.failedHead(failures.failed.length, failures.written)}</p>
          <ul className="checks">
            {failures.failed.map((f) => (
              <li key={f.file}>{W.failedOf(f.file.split("/").at(-1) as string, f.error)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {shown?.files && !failures ? (
        <>
          <p>{W.saveSays(files)}</p>
          <ul className="checks" aria-label={W.saveSays(files)}>
            {shown.files.changes.map((c) => (
              <li key={`${c.file}\u0000${c.field}`}>
                {`${factWords(c.field)} of ${c.file.split("/").at(-1) as string}: ${shownValue(c.from)} → ${shownValue(c.to)}`}
              </li>
            ))}
          </ul>
          {shown.files.conflicts?.length ? (
            <>
              <p>{W.conflictsHead}</p>
              <ul className="checks" aria-label={W.conflictsHead}>
                {shown.files.conflicts.map((c) => (
                  <li key={`${c.file}\u0000${c.fact}`}>
                    {W.conflictOf(
                      factWords(c.fact),
                      c.file.split("/").at(-1) as string,
                      c.values.map((v) => shownValue(v)),
                    )}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <p className="quiet">{W.saveThen}</p>
        </>
      ) : null}
      {shown?.cloud ? (
        <>
          <p>{W.saveOnSite(onSite)}</p>
          <ul className="checks" aria-label={W.saveOnSite(onSite)}>
            {shown.cloud.pictures.flatMap((p) =>
              p.changes.map((c) => (
                <li key={`${p.entry}\u0000${c.field}`}>
                  {`${factWords(c.field)} of ${p.name}: ${shownValue(c.from)} → ${shownValue(c.to)}`}
                </li>
              )),
            )}
          </ul>
          <p className="quiet">{W.saveOnSiteThen(album.startsWith(GALLERIES))}</p>
        </>
      ) : null}
      {shown && !failures ? (
        <button
          type="button"
          className="action"
          data-primary
          disabled={nothing}
          aria-disabled={busy}
          onClick={() => void write()}
        >
          {busy ? W.saving : onSite ? W.writeBoth(files, onSite) : W.writeN(files)}
        </button>
      ) : null}
    </section>
  );
};

/** What the pictures' grid is given: whose pictures, and what their page does with a cover. */
export interface GridProps {
  /** The album, as the media routes name it: a page path, or `studio/clients/<name>`. */
  readonly album: string;
  /** The version of the page's files: the pictures are read again as it changes. */
  readonly stamp: string;
  /** The page's covers, by file number, first first. */
  readonly covers: readonly number[];
  /** Sets the page's covers; none for a client gallery, whose cover is in gallery.yaml. */
  readonly onCover?: (covers: number[]) => void;
  /** A client gallery's: Stage is Send, straight to the client bucket. */
  readonly send?: boolean;
  /**
   * Tells the panel a screen of the grid's own is open, so its Back steps back to the grid. With
   * none, each such screen has its own Back to the grid.
   */
  readonly inner?: EditorProps["inner"];
}

/** The Pictures row's editor. */
export const Pictures = ({ page, row, save, inner }: EditorProps) => (
  <PictureGrid
    {...(inner ? { inner } : {})}
    album={albumOf(page.folder)}
    stamp={page.stamp}
    covers={row.covers ?? []}
    // The last cover taken off takes the list off: a page's covers, when it has any, are one or more.
    onCover={(next) =>
      save([next.length ? { path: ["covers"], value: next } : { path: ["covers"] }])
    }
  />
);

/** A page's pictures, or a client gallery's: the grid and the screens it steps into. */
export const PictureGrid = ({ album, stamp, covers, onCover, send = false, inner }: GridProps) => {
  const { media: got, error, again } = usePictures(album, stamp);
  const kept = useKept(album);
  // A client gallery's photos go without alt text: none is asked for there.
  const wantsAlt = !album.startsWith(GALLERIES);
  const { view, said, held } = kept;
  const [filter, setFilter] = useState<Filter>("all");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  /** Where the focus goes once the grid shows again: what was opened from it. */
  const backTo = useRef<string>(undefined);
  const pictures = useMemo(() => (got?.pictures ?? []).map((p) => withHeld(p, held)), [got, held]);
  // Edits made on the site while a folder was away: each whose picture is here now waits for
  // Save edits, which writes it into the files; the rest go on waiting.
  const [away, setAway] = useState(0);
  useEffect(() => {
    if (!got) return undefined;
    let live = true;
    media<Change[]>(`/cloud-edit/waiting?${new URLSearchParams({ album })}`, undefined)
      .then((waiting) => {
        if (!live) return undefined;
        const here = waiting.flatMap((c) => {
          const p = waitingFor(c, got.pictures);
          return p ? [heldOfWaiting(c, p)] : [];
        });
        setAway(waiting.length - here.length);
        keep(album, (k) => {
          const fresh = here.filter((h) => !k.held.some((x) => x.waiting === h.waiting));
          return fresh.length ? { ...k, held: [...k.held, ...fresh] } : k;
        });
        return undefined;
      })
      // A waiting list that can't be read leaves the edits where they are: they wait on.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [album, got]);
  const shown = pictures.filter((p) => passes(p, filter));

  const say = useCallback(
    (words: string | undefined) => keep(album, (k) => ({ ...k, said: words })),
    [album],
  );
  const open = useCallback(
    (next: View, from?: string): void => {
      if (next.name === "grid") backTo.current = from;
      // A screen opened starts with nothing said; back on the grid, the last word stays.
      keep(album, (k) => ({ ...k, view: next, said: next.name === "grid" ? k.said : undefined }));
    },
    [album],
  );
  const toGrid = (from: string) => () => open({ name: "grid" }, from);
  // On a screen of its own, the panel's Back steps back to the grid, which takes the focus again
  // where it was.
  const from = view.name === "one" ? view.id : view.name;
  useEffect(() => {
    inner?.(
      from === "grid" ? undefined : { to: W.pictures, back: () => open({ name: "grid" }, from) },
    );
  }, [from, inner, open]);
  useEffect(() => () => inner?.(undefined), [inner]);

  // Back on the grid, the focus goes to what was opened from it.
  useEffect(() => {
    const to = backTo.current;
    if (view.name !== "grid" || !to) return;
    backTo.current = undefined;
    root.current?.querySelector<HTMLElement>(`[data-focus="${CSS.escape(to)}"]`)?.focus();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- on each return to the grid
  }, [view.name]);

  /** Runs a write, says how it went, and reads the pictures again. */
  const doing = useCallback(
    async (what: () => Promise<void>, done: string): Promise<void> => {
      setBusy(true);
      try {
        await what();
        say(done);
      } catch (e) {
        say((e as Error).message);
      } finally {
        setBusy(false);
        again();
      }
    },
    [again, say],
  );
  const filesOf = (ids: Iterable<string>): string[] =>
    [...ids].flatMap(
      (id) => pictures.find((p) => p.id === id)?.stack?.files.map((f) => f.file) ?? [],
    );
  /** The site's copies of the pictures with no files here. */
  const cloudOf = (ids: Iterable<string>): CloudRef[] =>
    [...ids].flatMap((id) => {
      const p = pictures.find((q) => q.id === id);
      return p && !p.stack && p.cloud ? [p.cloud.ref] : [];
    });
  /** Holds an edit of pictures' files for Save edits: nothing is written yet. */
  const onFiles =
    (ids: readonly string[]) =>
    (title: string, edit: Omit<FileEdit, "files">): void => {
      const files = filesOf(ids);
      const cloud = cloudOf(ids);
      if (!files.length && !cloud.length) return;
      keep(album, (k) => ({
        ...k,
        said: W.heldEdit(title),
        held: [...k.held, { title, edit: { ...edit, files, ...(cloud.length ? { cloud } : {}) } }],
      }));
    };

  if (error) return <p role="alert">{W.unread(error)}</p>;
  if (!got) return <p className="quiet">{W.reading}</p>;

  const waitingBar = held.length ? (
    <section className="pic-held" aria-label={W.waitingEdits(held.length)}>
      <p>{W.waitingEdits(held.length)}</p>
      <button
        type="button"
        className="action"
        data-primary
        data-focus="save"
        onClick={() => open({ name: "save" })}
      >
        {W.saveEdits}
      </button>
      <button
        type="button"
        className="action"
        onClick={() => {
          // The files' values stand: the site's edits waiting for them are dropped too.
          void dropWaiting(album, held)
            .then(() => keep(album, (k) => ({ ...k, held: [], said: W.discarded })))
            .catch((e: unknown) => say((e as Error).message));
          root.current?.querySelector<HTMLElement>('[data-focus="add"]')?.focus();
        }}
      >
        {W.discard}
      </button>
    </section>
  ) : null;
  const saidLine = (
    <output className="live-said" aria-live="polite">
      {said ?? ""}
    </output>
  );

  const body = (() => {
    if (view.name === "places")
      return (
        <Places
          pictures={got?.pictures ?? []}
          held={held}
          onBack={toGrid("places")}
          onHold={(edits, words) =>
            keep(album, (k) => ({ ...k, held: [...k.held, ...edits], said: words }))
          }
        />
      );
    if (view.name === "add")
      return (
        <Add
          album={album}
          onBack={toGrid("add")}
          onDone={(words) => {
            say(words);
            again();
          }}
        />
      );
    if (view.name === "stage")
      return (
        <Stage
          album={album}
          send={send}
          noAlt={wantsAlt ? pictures.filter((p) => p.mark !== undefined && !p.facts.alt).length : 0}
          onBack={toGrid("stage")}
          onDone={(words) => {
            say(words);
            open({ name: "grid" }, "stage");
            again();
          }}
        />
      );
    if (view.name === "save")
      return (
        <Save
          album={album}
          held={held}
          onBack={toGrid("save")}
          onDone={(words) => {
            keep(album, (k) => ({ ...k, held: [], said: words }));
            open({ name: "grid" }, "stage");
            again();
          }}
          onHeld={(left) => keep(album, (k) => ({ ...k, held: left }))}
        />
      );
    if (view.name === "one") {
      const picture = pictures.find((p) => p.id === view.id);
      if (picture)
        return (
          <Details
            picture={picture}
            covers={covers}
            wantsAlt={wantsAlt}
            busy={busy}
            onBack={toGrid(picture.id)}
            onFiles={onFiles([picture.id])}
            onCover={
              onCover &&
              ((next) => {
                onCover(next);
                say(next.includes(numberOf(picture) as number) ? W.coverSet : W.coverOff);
              })
            }
            onOff={(off) =>
              void doing(
                () => changeLocal((local) => skipped(local, album, filesOf([picture.id]), off)),
                off ? W.tookOff(nameOf(picture)) : W.putBackDone(nameOf(picture)),
              )
            }
          />
        );
    }
    return null;
  })();
  if (body)
    return (
      <div ref={root} className="pic-root">
        {inner ? null : (
          <button type="button" className="action" onClick={() => open({ name: "grid" }, from)}>
            {W.back}
          </button>
        )}
        {view.name === "save" ? null : waitingBar}
        {body}
        {saidLine}
      </div>
    );

  const waiting = pictures.filter((p) => p.mark !== undefined).length;
  return (
    <div ref={root} className="pic-root">
      <section className="pics" aria-label={W.pictures}>
        <div className="pic-bar">
          <button
            type="button"
            className="action"
            data-focus="add"
            onClick={() => open({ name: "add" })}
          >
            {W.addPictures}
          </button>
          <button
            type="button"
            className="action"
            data-focus="places"
            onClick={() => open({ name: "places" })}
          >
            {PLACE_WORDS.open}
          </button>
          <button
            type="button"
            className="action"
            data-focus="stage"
            data-primary={waiting ? true : undefined}
            onClick={() => open({ name: "stage" })}
          >
            {send ? (waiting ? W.sendN(waiting) : W.send) : waiting ? W.stageN(waiting) : W.stage}
          </button>
        </div>
        {waitingBar}
        <fieldset className="pic-filters">
          <legend>{W.show}</legend>
          {FILTERS.filter((f) => wantsAlt || f !== "alt").map((f) => (
            <button
              key={f}
              type="button"
              className="chip"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
            >
              {f === "waiting" && send ? W.waitingSend : W.filter[f]}{" "}
              {pictures.filter((p) => passes(p, f)).length}
            </button>
          ))}
        </fieldset>
        {got.offline.length ? <p className="quiet">{W.offline(got.offline)}</p> : null}
        {away ? <p className="quiet">{W.waitAway(away)}</p> : null}
        {picked.size ? (
          <Picked
            count={picked.size}
            busy={busy}
            onFiles={onFiles([...picked])}
            onClear={() => setPicked(new Set())}
          />
        ) : null}
        {saidLine}
        {shown.length ? (
          <ul className="pic-grid">
            {shown.map((p) => {
              const name = nameOf(p);
              const states = statesOf(p, covers, wantsAlt);
              return (
                <li key={p.id} className="pic-tile" data-off={isOff(p) ? true : undefined}>
                  <button
                    type="button"
                    className="pic-open"
                    data-focus={p.id}
                    title={name}
                    aria-label={[name, ...states].join(", ")}
                    onClick={() => open({ name: "one", id: p.id })}
                  >
                    <Thumb picture={p} className="pic-thumb" />
                  </button>
                  {states.length ? (
                    <span className="pic-states" aria-hidden="true">
                      {states.slice(0, 2).join(" · ")}
                    </span>
                  ) : null}
                  {p.stack ? (
                    <label className="pic-pick">
                      <input
                        type="checkbox"
                        checked={picked.has(p.id)}
                        onChange={(e) => {
                          const next = new Set(picked);
                          if (e.target.checked) next.add(p.id);
                          else next.delete(p.id);
                          setPicked(next);
                        }}
                      />
                      <span className="vh">{W.pick(name)}</span>
                    </label>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="quiet">{pictures.length ? W.noneShown : W.none}</p>
        )}
      </section>
    </div>
  );
};
