// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A picture's details, and several pictures picked for one edit: alt text, caption, tags, its
 * place, Set as cover and Take off the page. Each screen gives the focus to its heading as it
 * opens and Escape steps back before it reaches the panel.
 *
 * @module
 */

import { type RefObject, useEffect, useId, useRef, useState } from "react";
import type { Picture } from "../../../app/albums/types.ts";
import { MEDIA_API } from "../api.ts";
import { PICTURE_WORDS as W } from "../words.ts";
import {
  coversWith,
  type FileEdit,
  GALLERIES,
  isOff,
  nameOf,
  numberOf,
  statesOf,
  textEdit,
  thumbOf,
} from "./model.ts";

/** A picture's image: its thumbnail over its blurred preview, which stays if the thumbnail can't load. */
export const Thumb = ({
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
export const Details = ({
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
          {wantsAlt ? (
            <Field
              label={W.alt}
              rows={2}
              value={picture.facts.alt ?? ""}
              onSave={(v) => onFiles(W.altOf(name), textEdit([], "alt", v))}
            />
          ) : null}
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
export const Picked = ({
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
