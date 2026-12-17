// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import type { FileEdit } from "../meta/edit.ts";
import type { Fact } from "../meta/facts.ts";
import { answer, api, type Previewed, type Stack } from "./api.ts";
import {
  factEdits,
  filesOf,
  named,
  RELEASES,
  shared,
  TAG_GROUPS,
  type TagGroup,
  tagChanges,
  tagPath,
  tagsOn,
  WORDS,
} from "./edit.ts";
import type { Section } from "./Inspector.tsx";
import { label } from "./model.ts";

/** An example of each group's tags, for its box. */
const EXAMPLES: Readonly<Record<TagGroup, string>> = {
  who: "Ana; Pets|Rex",
  what: "Animals|Seal; Ice",
  scene: "Zodiac; Shore",
  keywords: "blue; cold",
};

/** What every editor is given: the pictures picked, and where a preview goes. */
interface EditorProps {
  readonly stacks: readonly Stack[];
  readonly onPreview: (preview: Previewed) => void;
  /** Closes the editor, keeping nothing. */
  readonly onCancel: () => void;
}

/** A form's buttons: Cancel, and Review changes, which previews them. */
const Actions = (props: { readonly pending: boolean; readonly onCancel: () => void }) => (
  <div className="form-actions">
    <button type="button" className="btn btn--ghost btn--sm" onClick={props.onCancel}>
      Cancel
    </button>
    <button type="submit" className="btn btn--primary btn--sm" disabled={props.pending}>
      Review changes
    </button>
  </div>
);

/** Previews edits, or a fix, and hands the preview on. */
export const usePreviewing = (onPreview: (preview: Previewed) => void) => {
  const edits = useMutation({
    mutationFn: (asked: { title: string; edits: FileEdit[] }) =>
      answer(api.edits.$post({ json: asked as never })),
    onSuccess: onPreview,
  });
  const fixes = useMutation({
    mutationFn: (asked: {
      title: string;
      fix: {
        files: string[];
        only: ("times" | "places")[];
        shift?: string;
        rezone?: boolean;
        pairs?: { camera: string; phone: string }[];
      };
    }) => answer(api.fixes.$post({ json: asked })),
    onSuccess: onPreview,
  });
  return {
    edit: (title: string, list: FileEdit[]): void => {
      if (list.length) edits.mutate({ title, edits: list });
    },
    fix: fixes.mutate,
    pending: edits.isPending || fixes.isPending,
    error: edits.error ?? fixes.error,
  };
};

/** A form's fields, each as the stacks share it (blank where they differ). */
const sharedOf = (stacks: readonly Stack[], facts: readonly Fact[]) =>
  Object.fromEntries(facts.map((f) => [f, shared(stacks, f)])) as Partial<Record<Fact, string>>;

/** Fields that set facts: words, or a place's parts. */
const FactForm = (
  props: EditorProps & { readonly facts: readonly Fact[]; readonly what: string },
) => {
  const before = sharedOf(props.stacks, props.facts);
  const [draft, setDraft] = useState<Partial<Record<Fact, string>>>(() =>
    Object.fromEntries(props.facts.map((f) => [f, before[f] ?? ""])),
  );
  const run = usePreviewing(props.onPreview);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    run.edit(`${props.what} for ${named(props.stacks)}`, factEdits(props.stacks, before, draft));
  };
  return (
    <form className="editor" onSubmit={submit}>
      {props.facts.map((f) => (
        <label key={f}>
          <span>{label(f)}</span>
          <input
            value={draft[f] ?? ""}
            placeholder={before[f] === undefined ? "Several values" : ""}
            onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))}
          />
        </label>
      ))}
      <Actions pending={run.pending} onCancel={props.onCancel} />
      {run.error && <p className="problem">{run.error.message}</p>}
    </form>
  );
};

/** Words: title, headline, caption, alt text, creator, credit and copyright. */
export const WordsEditor = (props: EditorProps) => (
  <FactForm {...props} facts={WORDS} what="Words" />
);

/** Tags: each group's tags with a button to take one off and a box to add some; the release. */
export const TagsEditor = (props: EditorProps) => {
  const known = useQuery({ queryKey: ["tags"], queryFn: () => answer(api.tags.$get()) });
  const [add, setAdd] = useState<readonly string[]>([]);
  const [remove, setRemove] = useState<readonly string[]>([]);
  const [typed, setTyped] = useState<Partial<Record<TagGroup, string>>>({});
  const [release, setRelease] = useState("");
  const run = usePreviewing(props.onPreview);
  const adding = (group: TagGroup): void => {
    const tags = (typed[group] ?? "")
      .split(";")
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => tagPath(group, t));
    setAdd((a) => [...new Set([...a, ...tags])]);
    setTyped((t) => ({ ...t, [group]: "" }));
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const edits = tagChanges(props.stacks, add, remove);
    const set = factEdits(props.stacks, {}, release ? { release } : {});
    const merged = props.stacks.map((s, n) =>
      Object.assign({ files: filesOf(s) }, edits[n], set[n]),
    );
    if (edits.length || set.length) run.edit(`Tags for ${named(props.stacks)}`, merged);
  };
  return (
    <form className="editor" onSubmit={submit}>
      {TAG_GROUPS.map((group) => (
        <fieldset key={group}>
          <legend>{label(group)}</legend>
          <ul className="chips">
            {tagsOn(props.stacks, group).map(([tag, n]) => {
              const path = tagPath(group, tag);
              const off = remove.includes(path);
              return (
                <li key={tag} data-off={off || undefined}>
                  {tag}
                  {props.stacks.length > 1 && <small>{n}</small>}
                  <button
                    type="button"
                    aria-label={off ? `Keep ${tag}` : `Take off ${tag}`}
                    onClick={() =>
                      setRemove((r) => (off ? r.filter((x) => x !== path) : [...r, path]))
                    }
                  >
                    {off ? "↺" : "×"}
                  </button>
                </li>
              );
            })}
            {add
              .filter((a) => (group === "keywords" ? !a.includes("|") : a.startsWith(`${group}|`)))
              .map((a) => (
                <li key={a} data-new>
                  {group === "keywords" ? a : a.slice(group.length + 1)}
                  <button
                    type="button"
                    aria-label={`Don't add ${a}`}
                    onClick={() => setAdd((all) => all.filter((x) => x !== a))}
                  >
                    ×
                  </button>
                </li>
              ))}
          </ul>
          <input
            aria-label={`Add ${group}`}
            list={`known-${group}`}
            placeholder={`Add: ${EXAMPLES[group]}`}
            value={typed[group] ?? ""}
            onChange={(e) => setTyped((t) => ({ ...t, [group]: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              adding(group);
            }}
          />
          <datalist id={`known-${group}`}>
            {known.data?.[group].map((t) => (
              <option key={t.tag} value={t.tag}>
                {t.pictures}
              </option>
            ))}
          </datalist>
        </fieldset>
      ))}
      <label>
        <span>Release</span>
        <select value={release} onChange={(e) => setRelease(e.target.value)}>
          <option value="">{shared(props.stacks, "release") || "Leave as it is"}</option>
          {RELEASES.map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
        </select>
      </label>
      <Actions pending={run.pending} onCancel={props.onCancel} />
      {run.error && <p className="problem">{run.error.message}</p>}
    </form>
  );
};

/** Place: search a town, type the parts, or let the fixer guess. */
export const PlaceEditor = (props: EditorProps) => {
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const town = useQuery({
    queryKey: ["town", asked],
    queryFn: () => answer(api.towns.$get({ query: { q: asked } })),
    enabled: asked !== "",
  });
  const run = usePreviewing(props.onPreview);
  const found = town.data?.town;
  const use = (): void => {
    if (!found?.at) return;
    run.edit(
      `Place for ${named(props.stacks)}`,
      factEdits(
        props.stacks,
        {},
        {
          lat: String(found.at.lat),
          lon: String(found.at.lon),
          ...(found.town ? { town: found.town } : {}),
          ...(found.state ? { state: found.state } : {}),
          ...(found.country ? { country: found.country } : {}),
        },
      ),
    );
  };
  return (
    <div className="editor">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setAsked(q.trim());
        }}
      >
        <label>
          <span>Town</span>
          <input
            type="search"
            value={q}
            placeholder="Ushuaia, or Paris,FR"
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
      </form>
      {town.data &&
        (found ? (
          <p>
            {[found.town, found.state, found.country].filter(Boolean).join(", ")}{" "}
            <button type="button" className="btn btn--primary btn--sm" onClick={use}>
              Put them here
            </button>
          </p>
        ) : (
          <p className="muted">No town by that name.</p>
        ))}
      <FactForm {...props} facts={["lat", "lon", "town", "state", "country"]} what="Place" />
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        disabled={run.pending}
        onClick={() =>
          run.fix({
            title: `Places for ${named(props.stacks)}`,
            fix: { files: props.stacks.flatMap(filesOf), only: ["places"] },
          })
        }
      >
        Guess places
      </button>
      {run.error && <p className="problem">{run.error.message}</p>}
    </div>
  );
};

/**
 * Time: the capture time and zone, a shift for them all, the fixer's guesses, and two pictures of
 * one moment (a camera's and the phone's) to set the camera's clock by.
 */
export const TimeEditor = (props: EditorProps & { readonly all: readonly Stack[] }) => {
  const [shift, setShift] = useState("");
  const run = usePreviewing(props.onPreview);
  const files = props.stacks.flatMap(filesOf);
  const cameras = new Set(props.stacks.map((s) => s.camera));
  const [camera, phone] = props.stacks;
  return (
    <div className="editor">
      <FactForm
        {...props}
        facts={props.stacks.length === 1 ? ["taken", "zone"] : ["zone"]}
        what="Time"
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (shift.trim())
            run.fix({
              title: `Shift ${named(props.stacks)} by ${shift.trim()}`,
              fix: { files, only: ["times"], shift: shift.trim() },
            });
        }}
      >
        <label>
          <span>Shift</span>
          <input
            value={shift}
            placeholder="+1h02m or -30m"
            onChange={(e) => setShift(e.target.value)}
          />
        </label>
      </form>
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        disabled={run.pending}
        onClick={() =>
          run.fix({
            title: `Times for ${named(props.stacks)}`,
            fix: { files, only: ["times", "places"], rezone: true },
          })
        }
      >
        Fix times
      </button>
      {props.stacks.length === 2 && cameras.size === 2 && camera && phone && (
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          disabled={run.pending}
          onClick={() =>
            run.fix({
              title: `Clock of ${camera.camera ?? "the camera"} by ${phone.camera ?? "the phone"}`,
              fix: {
                files: props.all.filter((s) => s.camera === camera.camera).flatMap(filesOf),
                only: ["times"],
                pairs: [{ camera: camera.id, phone: phone.id }],
              },
            })
          }
        >
          Same moment: set the first one's clock by the second
        </button>
      )}
      {run.error && <p className="problem">{run.error.message}</p>}
    </div>
  );
};

/** The editor for an inspector section. */
export const Editor = (
  props: EditorProps & { readonly section: Section; readonly all: readonly Stack[] },
) => {
  const key = props.stacks.map((s) => s.id).join("\n");
  if (props.section === "words") return <WordsEditor key={key} {...props} />;
  if (props.section === "tags") return <TagsEditor key={key} {...props} />;
  if (props.section === "place") return <PlaceEditor key={key} {...props} />;
  return <TimeEditor key={key} {...props} />;
};
