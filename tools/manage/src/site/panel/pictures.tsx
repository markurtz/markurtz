// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Pictures row: the page's pictures in a grid, each with where it stands, and the screens it
 * steps into. A picture opens its details (alt text, caption, tags, its place, Set as cover, Take
 * off the page); picked together, several take one edit; Add pictures attaches a folder; Stage
 * makes the web copies on this machine, which Publish uploads.
 *
 * Words and tags are written into the picture's own files, as the media tools always have, and
 * Stage carries them into the page's media.yaml. A cover is the page's, so it is written into
 * page.yaml at once. Taking a picture off the page puts its file on its folder's skip list, so
 * the next Stage takes it off; Put back takes it off that list.
 *
 * @module
 */

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import type { AlbumMedia, Picture } from "../../app/albums/types.ts";
import type { Local } from "../../app/albums/local.ts";
import type { AlbumSync } from "../../app/sync/plan.ts";
import { MEDIA_API, readJson } from "./api.ts";
import type { EditorProps } from "./registry.ts";
import { PICTURE_WORDS as W } from "./words.ts";

/** What the grid shows. */
export type Filter = "all" | "alt" | "draft" | "waiting" | "off";

/** The filters, in order. */
const FILTERS: readonly Filter[] = ["all", "alt", "draft", "waiting", "off"];

/** Where the row stands: the grid, a picture's details, Add pictures, or Stage's look. */
type View =
  | { readonly name: "grid" }
  | { readonly name: "one"; readonly id: string }
  | { readonly name: "add" }
  | { readonly name: "stage" };

/** A media route's answer, or its reason as an error. */
const media = <T,>(path: string, body?: unknown, method = "POST"): Promise<T> =>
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

/** What a picture's tile says of it, in words, most pressing first. */
export const statesOf = (p: Picture, covers: readonly number[]): string[] => [
  ...(isOff(p) ? [W.off] : []),
  ...(p.mark ? [W.mark[p.mark]] : []),
  ...(p.cloud?.draft ? [W.draft] : []),
  ...(!p.facts.alt ? [W.noAlt] : []),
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

/** The album a page is: its page path, the folder less a post's month. */
export const albumOf = (folder: string): string =>
  folder.replace(/^(blog\/posts\/)\d{4}-\d{2}-/, "$1");

/** One edit to the files of some pictures, as the media routes take it. */
interface FileEdit {
  readonly files: readonly string[];
  readonly set?: Readonly<Record<string, string>>;
  readonly clear?: readonly string[];
  readonly add?: readonly string[];
  readonly remove?: readonly string[];
}

/** Writes an edit into pictures' files: previewed, then written as it was shown. */
const writeFiles = async (title: string, edits: readonly FileEdit[]): Promise<void> => {
  const { id } = await media<{ id: string }>("/edits", { title, edits });
  await media<unknown>(`/previews/${id}/write`, {});
};

/** A text's edit for some files: set, or cleared when empty. */
const textEdit = (files: readonly string[], fact: string, value: string): FileEdit =>
  value.trim() ? { files, set: { [fact]: value.trim() } } : { files, clear: [fact] };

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
const changeLocal = async (change: (local: Local) => Local): Promise<void> => {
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

/** A text field written when it is left, or on Save. */
const Field = ({
  label,
  value,
  multiline,
  onSave,
}: {
  readonly label: string;
  readonly value: string;
  readonly multiline?: boolean;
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
      {multiline ? (
        <textarea
          id={id}
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={leave}
        />
      ) : (
        <input id={id} value={text} onChange={(e) => setText(e.target.value)} onBlur={leave} />
      )}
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
                onClick={() => onChange({ remove: [`${g}|${t}`] }, W.tagRemoved(t))}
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
          value={text}
          placeholder={W.newTag}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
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

/** One picture's details. */
const Details = ({
  picture,
  covers,
  onBack,
  onFiles,
  onCover,
  onOff,
  busy,
}: {
  readonly picture: Picture;
  readonly covers: readonly number[];
  readonly onBack: () => void;
  readonly onFiles: (title: string, edit: Omit<FileEdit, "files">) => void;
  readonly onCover: ((n: number) => void) | undefined;
  readonly onOff: (off: boolean) => void;
  readonly busy: boolean;
}) => {
  const n = numberOf(picture);
  const files = picture.stack?.files.map((f) => f.file) ?? [];
  const name = nameOf(picture);
  return (
    <section className="pic-one" aria-label={W.detailsOf(name)}>
      <button type="button" className="action" onClick={onBack}>
        {W.back}
      </button>
      <Thumb picture={picture} className="pic-big" />
      <p className="quiet">{[name, ...statesOf(picture, covers)].join(" · ")}</p>
      {files.length ? (
        <>
          <Field
            label={W.alt}
            value={picture.facts.alt ?? ""}
            onSave={(v) => onFiles(W.altOf(name), textEdit([], "alt", v))}
          />
          <Field
            label={W.caption}
            multiline
            value={picture.facts.caption ?? ""}
            onSave={(v) => onFiles(W.captionOf(name), textEdit([], "caption", v))}
          />
          <Tags picture={picture} onChange={(edit, title) => onFiles(title, edit)} />
        </>
      ) : (
        <p className="quiet">{W.attachToEdit}</p>
      )}
      <Place picture={picture} />
      <div className="pic-actions">
        {n !== undefined && onCover ? (
          <button
            type="button"
            className="action"
            disabled={busy || covers[0] === n}
            onClick={() => onCover(n)}
          >
            {covers[0] === n ? W.isCover : W.setCover}
          </button>
        ) : null}
        {files.length ? (
          <button
            type="button"
            className="action"
            data-danger={isOff(picture) ? undefined : true}
            disabled={busy}
            onClick={() => onOff(!isOff(picture))}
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

/** Add pictures: a folder of this machine's, attached to the page. */
const Add = ({
  album,
  onBack,
  onDone,
}: {
  readonly album: string;
  readonly onBack: () => void;
  readonly onDone: () => void;
}) => {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pick = async (): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      const { paths } = await media<{ paths: string[] }>("/pick-folders", {});
      if (paths.length) {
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
        onDone();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="pic-add" aria-label={W.addPictures}>
      <button type="button" className="action" onClick={onBack}>
        {W.back}
      </button>
      <p>{W.addHow}</p>
      <button
        type="button"
        className="action"
        data-primary
        disabled={busy}
        onClick={() => void pick()}
      >
        {W.pickFolder}
      </button>
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};

/**
 * Stage: what the next copies are, looked at first, then made on this machine. For a client
 * gallery it is Send: its photos go straight to the client bucket, as they always have.
 */
const Stage = ({
  album,
  send = false,
  onBack,
  onDone,
}: {
  readonly album: string;
  readonly send?: boolean;
  readonly onBack: () => void;
  readonly onDone: () => void;
}) => {
  const [look, setLook] = useState<{ id: string; sync: AlbumSync } | { error: string }>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    media<{ id: string; sync: AlbumSync }>("/album-sync/preview", { album })
      .then((got) => live && setLook(got))
      .catch((e: unknown) => live && setLook({ error: (e as Error).message }));
    return () => {
      live = false;
    };
  }, [album]);
  const run = async (id: string): Promise<void> => {
    setBusy(true);
    try {
      await media<unknown>(`/cloud/${id}/run`, {});
      onDone();
    } catch (e) {
      setLook({ error: (e as Error).message });
      setBusy(false);
    }
  };
  const counts =
    look && "sync" in look
      ? {
          add: look.sync.send.length,
          change: look.sync.update.length,
          off: look.sync.remove.length,
        }
      : undefined;
  return (
    <section className="pic-stage" aria-label={send ? W.send : W.stage}>
      <button type="button" className="action" onClick={onBack}>
        {W.back}
      </button>
      {look === undefined ? <p className="quiet">{W.looking}</p> : null}
      {look && "error" in look ? <p role="alert">{look.error}</p> : null}
      {counts && look && "id" in look ? (
        <>
          <p>{send ? W.sendSays(counts) : W.stageSays(counts)}</p>
          {look.sync.parts.flatMap((part) =>
            "leftOut" in part && part.leftOut
              ? [
                  <p key={`${part.path}-left`} className="quiet">
                    {W.leftOut(part.leftOut, part.rule)}
                  </p>,
                ]
              : [],
          )}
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
            disabled={busy || counts.add + counts.change + counts.off === 0}
            onClick={() => void run(look.id)}
          >
            {send ? W.sendNow : W.stageNow}
          </button>
        </>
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
  /** Makes a picture the page's cover; none for a client gallery, whose cover is in gallery.yaml. */
  readonly onCover?: (n: number) => void;
  /** A client gallery's: Stage is Send, straight to the client bucket. */
  readonly send?: boolean;
}

/** The Pictures row's editor. */
export const Pictures = ({ page, row, save }: EditorProps) => {
  const covers = row.covers ?? [];
  return (
    <PictureGrid
      album={albumOf(page.folder)}
      stamp={page.stamp}
      covers={covers}
      onCover={(n) => save([{ path: ["covers"], value: [n, ...covers.filter((c) => c !== n)] }])}
    />
  );
};

/** A page's pictures, or a client gallery's: the grid and the screens it steps into. */
export const PictureGrid = ({ album, stamp, covers, onCover, send = false }: GridProps) => {
  const { media: got, error, again } = usePictures(album, stamp);
  const [view, setView] = useState<View>({ name: "grid" });
  const [filter, setFilter] = useState<Filter>("all");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  const pictures = useMemo(() => got?.pictures ?? [], [got]);
  const shown = pictures.filter((p) => passes(p, filter));

  /** Runs a write, says how it went, and reads the pictures again. */
  const doing = useCallback(
    async (what: () => Promise<void>, done: string): Promise<void> => {
      setBusy(true);
      try {
        await what();
        setSaid(done);
      } catch (e) {
        setSaid((e as Error).message);
      } finally {
        setBusy(false);
        again();
      }
    },
    [again],
  );
  const filesOf = (ids: Iterable<string>): string[] =>
    [...ids].flatMap(
      (id) => pictures.find((p) => p.id === id)?.stack?.files.map((f) => f.file) ?? [],
    );
  const onFiles =
    (ids: readonly string[]) =>
    (title: string, edit: Omit<FileEdit, "files">): void => {
      const files = filesOf(ids);
      if (!files.length) return;
      void doing(() => writeFiles(title, [{ ...edit, files }]), W.written(title));
    };

  if (error) return <p role="alert">{W.unread(error)}</p>;
  if (!got) return <p className="quiet">{W.reading}</p>;

  if (view.name === "add")
    return (
      <Add
        album={album}
        onBack={() => setView({ name: "grid" })}
        onDone={() => (setView({ name: "grid" }), again())}
      />
    );
  if (view.name === "stage")
    return (
      <Stage
        album={album}
        send={send}
        onBack={() => setView({ name: "grid" })}
        onDone={() => (setView({ name: "grid" }), setSaid(send ? W.sent : W.staged), again())}
      />
    );
  if (view.name === "one") {
    const picture = pictures.find((p) => p.id === view.id);
    if (picture)
      return (
        <>
          <Details
            picture={picture}
            covers={covers}
            busy={busy}
            onBack={() => setView({ name: "grid" })}
            onFiles={onFiles([picture.id])}
            onCover={onCover}
            onOff={(off) =>
              void doing(
                () => changeLocal((local) => skipped(local, album, filesOf([picture.id]), off)),
                off ? W.tookOff(nameOf(picture)) : W.putBackDone(nameOf(picture)),
              )
            }
          />
          {said ? <output>{said}</output> : null}
        </>
      );
  }

  const waiting = pictures.filter((p) => p.mark !== undefined).length;
  return (
    <section className="pics" aria-label={W.pictures}>
      <div className="pic-bar">
        <button type="button" className="action" onClick={() => setView({ name: "add" })}>
          {W.addPictures}
        </button>
        <button
          type="button"
          className="action"
          data-primary={waiting ? true : undefined}
          onClick={() => setView({ name: "stage" })}
        >
          {send ? (waiting ? W.sendN(waiting) : W.send) : waiting ? W.stageN(waiting) : W.stage}
        </button>
      </div>
      <fieldset className="pic-filters">
        <legend>{W.show}</legend>
        {FILTERS.map((f) => (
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
      {picked.size ? (
        <Picked
          count={picked.size}
          busy={busy}
          onFiles={onFiles([...picked])}
          onClear={() => setPicked(new Set())}
        />
      ) : null}
      {said ? <output>{said}</output> : null}
      {shown.length ? (
        <ul className="pic-grid">
          {shown.map((p) => {
            const name = nameOf(p);
            const states = statesOf(p, covers);
            return (
              <li key={p.id} className="pic-tile" data-off={isOff(p) ? true : undefined}>
                <button
                  type="button"
                  className="pic-open"
                  aria-label={[name, ...states].join(", ")}
                  onClick={() => setView({ name: "one", id: p.id })}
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
  );
};
