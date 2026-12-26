// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Settings' library-wide picture screens, over every attached folder: Faces, which tags every
 * picture a face is in, and Tags, which renames, merges or retires a tag across every picture and
 * the site's records, and files a plain keyword under Who, What or Scene in every picture with it. Like Save edits, nothing is written until its look is confirmed.
 *
 * @module
 */

import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useEscape } from "./kit/parts.tsx";
import { media } from "./pictures/model.ts";
import { LIBRARY_WORDS as W, PICTURE_WORDS } from "./words.ts";

/** A tag group: the three a picture's tags go under. */
const GROUPS = ["who", "what", "scene"] as const;
type Group = (typeof GROUPS)[number];

/** A tag with how many pictures carry it. */
interface TagCount {
  readonly tag: string;
  readonly pictures: number;
}

/** The library's tags, as GET /tags gives them. */
export interface LibraryTags {
  readonly who: readonly TagCount[];
  readonly what: readonly TagCount[];
  readonly scene: readonly TagCount[];
  readonly keywords: readonly TagCount[];
  readonly people: readonly {
    readonly who: string;
    readonly pictures: number;
    readonly released: number;
    readonly blocked: readonly string[];
  }[];
}

/** A face as GET /faces gives it. */
export interface Face {
  readonly name: string;
  readonly untagged: readonly string[];
  readonly tagged: number;
  readonly paths: readonly string[];
}

/** A look at file changes, as the edits routes give it. */
interface Look {
  readonly id: string;
  readonly title: string;
  readonly changes: readonly {
    readonly file: string;
    readonly field: string;
    readonly from?: unknown;
    readonly to?: unknown;
    readonly key: string;
  }[];
  readonly records?: { readonly files: number; readonly items: readonly string[] };
}

/** What a write did. */
interface Written {
  readonly written: number;
  readonly failed: readonly unknown[];
}

/** A file's name, from its path. */
const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** A value in a look, in words. */
const shown = (v: unknown): string =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)
    ? PICTURE_WORDS.nothing
    : Array.isArray(v)
      ? v.join(", ")
      : String(v);

/** What the library screens read once they open: its answer, or why it couldn't. */
const useRead = <T,>(path: string, again: number): { data?: T; error?: string } => {
  // Read again when the path or the count of asks changes; until then, nothing read.
  const key = `${path}#${again}`;
  const [got, setGot] = useState<{ key?: string; data?: T; error?: string }>({});
  useEffect(() => {
    let live = true;
    media<T>(path)
      .then((data) => {
        if (live) setGot({ key, data });
        return data;
      })
      .catch((e: unknown) => {
        if (live) setGot({ key, error: (e as Error).message });
      });
    return () => {
      live = false;
    };
  }, [key, path]);
  return got.key === key ? got : {};
};

/**
 * A look's changes and its confirm. With `pick`, each picture is listed with a check, and only
 * the picked ones are written.
 */
const Confirm = ({
  look,
  pick,
  onDone,
  onClose,
}: {
  readonly look: Look;
  readonly pick?: boolean;
  readonly onDone: (said: string) => void;
  readonly onClose: () => void;
}) => {
  // A picture's changes go together: by the lead file its keys start with.
  const leads = [...new Set(look.changes.map((c) => leadOf(c.key)))];
  const [picked, setPicked] = useState<readonly string[]>(leads);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const chosen = pick ? look.changes.filter((c) => picked.includes(leadOf(c.key))) : look.changes;
  const files = new Set(chosen.map((c) => c.file)).size;
  // Escape leaves it as it is, as its button does, unless a write is on its way.
  const box = useRef<HTMLFieldSetElement>(null);
  useEscape(box, () => busy || onClose());
  const write = (): void => {
    setBusy(true);
    setError(undefined);
    media<{ done: Written }>(
      `/previews/${look.id}/run`,
      pick ? { accept: chosen.map((c) => c.key) } : {},
    )
      .then(({ done }) =>
        onDone(
          done.failed.length
            ? W.writtenBut(done.written, done.failed.length)
            : W.written(done.written, look.records?.files ?? 0),
        ),
      )
      .catch((e: unknown) => {
        setError((e as Error).message);
        setBusy(false);
      });
  };
  return (
    <fieldset className="cl-ask" aria-label={look.title} aria-busy={busy} ref={box}>
      <p>{look.title}</p>
      {pick ? (
        <fieldset className="lib-pick">
          <legend>{W.pickPictures}</legend>
          {leads.map((l) => (
            <label key={l} className="pic-check">
              <input
                type="checkbox"
                checked={picked.includes(l)}
                onChange={() =>
                  setPicked((p) => (p.includes(l) ? p.filter((x) => x !== l) : [...p, l]))
                }
              />
              {fileName(l)}
            </label>
          ))}
        </fieldset>
      ) : (
        <ul className="checks" aria-label={look.title}>
          {look.changes.map((c) => (
            <li
              key={c.key}
            >{`${fileName(c.file)} · ${c.field}: ${shown(c.from)} → ${shown(c.to)}`}</li>
          ))}
        </ul>
      )}
      {look.records?.files ? (
        <p className="quiet">{W.records(look.records.files, look.records.items.length)}</p>
      ) : null}
      <div className="pic-actions">
        <button
          type="button"
          className="action"
          disabled={!(files || look.records?.files)}
          aria-disabled={busy || undefined}
          onClick={busy ? undefined : write}
        >
          {busy
            ? PICTURE_WORDS.saving
            : files || !look.records
              ? PICTURE_WORDS.writeN(files)
              : W.writeRecords}
        </button>
        <button
          type="button"
          className="action"
          aria-disabled={busy || undefined}
          onClick={busy ? undefined : onClose}
        >
          {W.keepAsIs}
        </button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </fieldset>
  );
};

/** What a screen says after a write, and its look and error. */
const useLook = () => {
  const [look, setLook] = useState<Look>();
  const [said, setSaid] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(0);
  const ask = (path: string, body: unknown): void => {
    setBusy(true);
    setError(undefined);
    setSaid(undefined);
    setLook(undefined);
    media<Look>(path, body)
      .then(setLook)
      .catch((e: unknown) => setError((e as Error).message))
      .finally(() => setBusy(false));
  };
  const confirm = (pick?: boolean): ReactNode =>
    look ? (
      <Confirm
        look={look}
        {...(pick ? { pick } : {})}
        onClose={() => setLook(undefined)}
        onDone={(words) => {
          setLook(undefined);
          setSaid(words);
          setAgain((n) => n + 1);
        }}
      />
    ) : null;
  const status = (
    <>
      {said ? <output>{said}</output> : null}
      {error ? <p role="alert">{error}</p> : null}
    </>
  );
  return { ask, busy, confirm, status, again, open: look !== undefined };
};

/** The lead file a change's key starts with; the whole key where it names nothing more. */
const leadOf = (key: string): string => {
  const end = key.indexOf("\u0000");
  return end < 0 ? key : key.slice(0, end);
};

/** Settings' Faces: the names Lightroom's face regions give, and a tag for each one's pictures. */
export const Faces = () => {
  const { ask, busy, confirm, status, again, open } = useLook();
  const faces = useRead<readonly Face[]>("/faces", again);
  // The face is kept by name and read from the list each time, so its count follows a write.
  const [pickedName, setPickedName] = useState<string>();
  const picked = faces.data?.find((f) => f.name === pickedName);
  const [group, setGroup] = useState<Group>("who");
  const [tag, setTag] = useState("");
  const list = useId();
  const pick = (face: Face): void => {
    setPickedName(face.name);
    setGroup("who");
    setTag(face.paths[0] ?? face.name);
  };
  const left = picked?.untagged.length ?? 0;
  return (
    <div className="lib">
      <p className="quiet">{W.facesSays}</p>
      {faces.error ? <p role="alert">{faces.error}</p> : null}
      {faces.data === undefined && !faces.error ? <p className="quiet">{W.loadingFaces}</p> : null}
      {faces.data?.length === 0 ? <p className="quiet">{W.noFaces}</p> : null}
      {faces.data?.length ? (
        <ul className="lib-list" aria-label={W.faces}>
          {faces.data.map((f) => (
            <li key={f.name}>
              <button
                type="button"
                className="action"
                aria-pressed={picked?.name === f.name}
                onClick={() => pick(f)}
              >
                {f.name}
              </button>
              <span className="quiet">
                {f.untagged.length ? W.toTag(f.untagged.length) : W.allTagged}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {picked && !open ? (
        <form
          className="lib-form"
          aria-label={W.tagFace(picked.name)}
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!busy) ask("/faces/tag", { name: picked.name, tag: `${group}|${tag.trim()}` });
          }}
        >
          <label>
            {W.group}
            <select value={group} onChange={(e) => setGroup(e.target.value as Group)}>
              {GROUPS.map((g) => (
                <option key={g} value={g}>
                  {PICTURE_WORDS.group[g]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {W.tagAs}
            <input value={tag} list={list} onChange={(e) => setTag(e.target.value)} />
          </label>
          <datalist id={list}>
            {[...new Set([...picked.paths, picked.name])].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </datalist>
          {group === "who" ? <p className="quiet">{W.needsRelease}</p> : null}
          <button
            type="submit"
            className="action"
            disabled={!left || !tag.trim()}
            aria-disabled={busy || undefined}
          >
            {left ? W.lookAt(left) : W.everyHasIt}
          </button>
        </form>
      ) : null}
      {confirm(true)}
      {status}
    </div>
  );
};

/** A tag change. */
type Verb = "rename" | "merge" | "retire";

/** Settings' Tags: the library's tag tree, to rename, merge or retire, and who has a release. */
/** The group of a tag written with it: "who" of `who|Family|Ana`. */
const groupOf = (full: string): string => full.slice(0, full.indexOf("|"));

export const Tags = () => {
  const { ask, busy, confirm, status, again, open } = useLook();
  const tags = useRead<LibraryTags>("/tags", again);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [into, setInto] = useState("");
  // One change takes tags of one group: a tick in another group starts over there.
  const toggle = (tag: string): void =>
    setPicked((p) =>
      p.includes(tag)
        ? p.filter((x) => x !== tag)
        : [...p.filter((x) => groupOf(x) === groupOf(tag)), tag],
    );
  const targets = useId();
  const change = (verb: Verb): void => {
    ask("/tags/change", {
      verb,
      tags: [...picked],
      ...(verb === "retire" ? {} : { into: into.trim() }),
    });
  };
  // What was ticked and typed goes once the change is written: a look refused, or left as it is,
  // keeps them to try again.
  const [doneAt, setDoneAt] = useState(again);
  if (doneAt !== again) {
    setDoneAt(again);
    setPicked([]);
    setInto("");
  }
  const data = tags.data;
  return (
    <div className="lib">
      <p className="quiet">{W.tagsSays}</p>
      {tags.error ? <p role="alert">{tags.error}</p> : null}
      {data === undefined && !tags.error ? <p className="quiet">{W.loadingTags}</p> : null}
      {data ? (
        <>
          {GROUPS.map((g) => (
            <fieldset key={g} className="lib-tree">
              <legend>{PICTURE_WORDS.group[g]}</legend>
              {data[g].length ? null : <p className="quiet">{W.noneYet}</p>}
              {data[g]
                .toSorted((a, b) => a.tag.localeCompare(b.tag))
                .map((t) => {
                  const full = `${g}|${t.tag}`;
                  const depth = t.tag.split("|").length - 1;
                  return (
                    <label
                      key={t.tag}
                      className="pic-check"
                      style={{ paddingInlineStart: `${depth * 1.25}rem` }}
                    >
                      <input
                        type="checkbox"
                        checked={picked.includes(full)}
                        disabled={open}
                        onChange={() => toggle(full)}
                      />
                      <span>{t.tag.slice(t.tag.lastIndexOf("|") + 1)}</span>{" "}
                      <span className="quiet">{W.count(t.pictures)}</span>
                    </label>
                  );
                })}
            </fieldset>
          ))}
          {data.keywords.length ? (
            <fieldset className="lib-tree">
              <legend>{W.keywords}</legend>
              <ul className="lib-list">
                {data.keywords.map((k) => (
                  <li key={k.tag} className="lib-keyword">
                    <span>{k.tag}</span> <span className="quiet">{W.count(k.pictures)}</span>
                    <span className="lib-file">
                      {GROUPS.map((g) => (
                        <button
                          key={g}
                          type="button"
                          className="action"
                          aria-label={W.fileUnder(k.tag, PICTURE_WORDS.group[g])}
                          disabled={open}
                          aria-disabled={busy || undefined}
                          onClick={() =>
                            busy || ask("/tags/change", { verb: "file", tags: [k.tag], into: g })
                          }
                        >
                          {PICTURE_WORDS.group[g]}
                        </button>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : null}
          {picked.length && !open ? (
            <fieldset className="lib-form" aria-label={W.change(picked.length)}>
              <label>
                {picked.length === 1 ? W.newName : W.mergeInto}
                <input value={into} list={targets} onChange={(e) => setInto(e.target.value)} />
              </label>
              {/* The group's other tags, to merge into one of them. */}
              <datalist id={targets}>
                {(data[groupOf(picked[0] as string) as (typeof GROUPS)[number]] ?? [])
                  .filter((t) => !picked.includes(`${groupOf(picked[0] as string)}|${t.tag}`))
                  .map((t) => (
                    <option key={t.tag} value={t.tag}>
                      {t.tag}
                    </option>
                  ))}
              </datalist>
              <div className="pic-actions">
                {picked.length === 1 ? (
                  <button
                    type="button"
                    className="action"
                    disabled={!into.trim()}
                    aria-disabled={busy || undefined}
                    onClick={() => busy || change("rename")}
                  >
                    {W.rename}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="action"
                  disabled={!into.trim()}
                  aria-disabled={busy || undefined}
                  onClick={() => busy || change("merge")}
                >
                  {W.merge}
                </button>
                <button
                  type="button"
                  className="action"
                  aria-disabled={busy || undefined}
                  onClick={() => busy || change("retire")}
                >
                  {W.retire}
                </button>
              </div>
            </fieldset>
          ) : null}
          {confirm()}
          {status}
          <h3 className="live-head">{W.people}</h3>
          {data.people.length ? (
            <ul className="lib-list" aria-label={W.people}>
              {data.people.map((p) => (
                <li key={p.who}>
                  <span>{p.who}</span>
                  <span className="quiet">{W.released(p.released, p.pictures)}</span>
                  {p.blocked.length ? (
                    <ul className="checks" aria-label={W.blocked(p.who)}>
                      {p.blocked.map((f) => (
                        <li key={f} data-warn>
                          {fileName(f)}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="quiet">{W.noPeople}</p>
          )}
        </>
      ) : null}
    </div>
  );
};
