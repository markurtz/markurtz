// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { answer, api, type Previewed } from "../api.ts";
import { useStore } from "../store/store.ts";
import { Truncate } from "../shared/Tip.tsx";
import { Listed } from "./Confirm.tsx";
import { GROUP_NAMES, TAG_GROUPS } from "../tags/model.ts";

/** A tag change. */
type Verb = "rename" | "merge" | "retire";

/** The library's tags, read once a drawer that shows them opens. */
export const useLibraryTags = () =>
  useQuery({ queryKey: ["tags"], queryFn: () => answer(api.tags.$get()) });

/**
 * The Tags drawer: the library's tag tree, each tag under the levels above it with how many
 * pictures carry it, to show its pictures, or to rename, merge or retire across every picture (and
 * the records), previewed in the review.
 */
export const TagsTool = (props: { readonly onPreview: (preview: Previewed) => void }) => {
  const tags = useLibraryTags();
  const [, store] = useStore((s) => s.album);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [into, setInto] = useState("");
  const change = useMutation({
    mutationFn: (verb: Verb) =>
      answer(
        api.tags.change.$post({
          json: { verb, tags: [...picked], ...(verb === "retire" ? {} : { into }) },
        }),
      ),
    onSuccess: (preview) => {
      setPicked([]);
      setInto("");
      props.onPreview(preview);
    },
  });
  const toggle = (tag: string): void =>
    setPicked((p) => (p.includes(tag) ? p.filter((x) => x !== tag) : [...p, tag]));
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    change.mutate((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") as Verb);
  };
  return (
    <div className="tag-tree">
      {tags.isPending && <p className="muted">Reading the library's tags…</p>}
      {tags.error && <p className="problem">{tags.error.message}</p>}
      {tags.data && (
        <form onSubmit={submit}>
          {TAG_GROUPS.map((g) => (
            <fieldset key={g}>
              <legend>{GROUP_NAMES[g]}</legend>
              {tags.data[g].length === 0 && <p className="muted">None yet.</p>}
              <ul>
                {tags.data[g]
                  .toSorted((a, b) => a.tag.localeCompare(b.tag))
                  .map((t) => {
                    const full = `${g}|${t.tag}`;
                    const depth = t.tag.split("|").length - 1;
                    return (
                      <li key={t.tag} style={{ paddingInlineStart: `${depth * 1.1}rem` }}>
                        <label>
                          <input
                            type="checkbox"
                            checked={picked.includes(full)}
                            onChange={() => toggle(full)}
                          />
                          <Truncate text={t.tag.slice(t.tag.lastIndexOf("|") + 1)} />
                        </label>
                        <button
                          type="button"
                          className="link"
                          aria-label={`Show ${t.tag}: ${t.pictures}`}
                          onClick={() => store.setFilter({ tags: [full] })}
                        >
                          <small>{t.pictures}</small>
                        </button>
                      </li>
                    );
                  })}
              </ul>
            </fieldset>
          ))}
          {tags.data.keywords.length > 0 && (
            <p className="muted">
              Plain keywords: {tags.data.keywords.map((k) => `${k.tag} (${k.pictures})`).join(", ")}
            </p>
          )}
          {picked.length > 0 && (
            <div className="editor">
              <input
                aria-label="New name"
                value={into}
                placeholder={picked.length === 1 ? "New name" : "Merge into"}
                onChange={(e) => setInto(e.target.value)}
              />
              {picked.length === 1 && (
                <button type="submit" value="rename" className="btn btn--sm">
                  Rename
                </button>
              )}
              <button type="submit" value="merge" className="btn btn--sm">
                Merge
              </button>
              <button type="submit" value="retire" className="btn btn--sm">
                Retire
              </button>
            </div>
          )}
          {change.error && <p className="problem">{change.error.message}</p>}
        </form>
      )}
    </div>
  );
};

/**
 * The People and releases drawer: everyone the Who tags name, with how many of their pictures
 * have a model release, and which can't go public for want of one.
 */
export const PeopleTool = () => {
  const tags = useLibraryTags();
  const [, store] = useStore((s) => s.album);
  return (
    <div className="people">
      {tags.isPending && <p className="muted">Reading the library's tags…</p>}
      {tags.error && <p className="problem">{tags.error.message}</p>}
      {tags.data?.people.length === 0 && <p className="muted">No one is tagged yet.</p>}
      <ul>
        {tags.data?.people.map((p) => (
          <li key={p.who}>
            <button
              type="button"
              aria-label={`Show ${p.who}`}
              onClick={() => store.setFilter({ tags: [`who|${p.who}`] })}
            >
              <span>{p.who}</span>
              <small>
                {p.released} of {p.pictures} released
              </small>
            </button>
            {p.blocked.length > 0 && (
              <Listed
                title="Can't go public, no release"
                items={p.blocked.map((f) => f.slice(f.lastIndexOf("/") + 1))}
                tone="problem"
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};
