// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, type SyntheticEvent, useState } from "react";
import { answer, api, type Previewed } from "./api.ts";
import { label } from "./model.ts";

/** The groups whose tags can be renamed, merged and retired. */
const GROUPS = ["who", "what", "scene"] as const;

/** A tag change. */
type Verb = "rename" | "merge" | "retire";

/**
 * The library's tags with their counts, to rename, merge or retire across every picture (and
 * the records); and the people, with how many of their pictures are released.
 */
export const TagsPanel = (props: {
  readonly onPreview: (preview: Previewed) => void;
  /** Searches the folder for a tag or a person. */
  readonly onSearch: (words: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const tags = useQuery({
    queryKey: ["tags"],
    queryFn: () => answer(api.tags.$get()),
    enabled: open,
  });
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
  /** Reads the tags the first time a panel opens, and keeps them. */
  const opened = (e: SyntheticEvent<HTMLDetailsElement>): void => {
    if (e.currentTarget.open) setOpen(true);
  };
  const toggle = (path: string): void =>
    setPicked((p) => (p.includes(path) ? p.filter((x) => x !== path) : [...p, path]));
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const verb = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") as Verb;
    change.mutate(verb);
  };
  return (
    <>
      <details className="tags" onToggle={opened}>
        <summary>Tags</summary>
        {tags.isFetching && !tags.data && <p className="muted">Reading the library's tags…</p>}
        {tags.error && <p className="problem">{tags.error.message}</p>}
        {tags.data && (
          <form onSubmit={submit}>
            {GROUPS.map((g) => (
              <fieldset key={g}>
                <legend>{label(g)}</legend>
                <ul>
                  {tags.data[g].map((t) => (
                    <li key={t.tag}>
                      <label>
                        <input
                          type="checkbox"
                          checked={picked.includes(`${g}|${t.tag}`)}
                          onChange={() => toggle(`${g}|${t.tag}`)}
                        />
                        {t.tag}
                      </label>
                      <button type="button" onClick={() => props.onSearch(t.tag)}>
                        <small>{t.pictures}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              </fieldset>
            ))}
            {tags.data.keywords.length > 0 && (
              <p className="muted">
                Keywords: {tags.data.keywords.map((k) => `${k.tag} (${k.pictures})`).join(", ")}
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
                  <button type="submit" name="verb" value="rename" className="btn btn--sm">
                    Rename
                  </button>
                )}
                <button type="submit" name="verb" value="merge" className="btn btn--sm">
                  Merge
                </button>
                <button type="submit" name="verb" value="retire" className="btn btn--sm">
                  Retire
                </button>
              </div>
            )}
            {change.error && <p className="problem">{change.error.message}</p>}
          </form>
        )}
      </details>
      <details className="people" onToggle={opened}>
        <summary>People</summary>
        {tags.data?.people.length === 0 && <p className="muted">No one is tagged yet.</p>}
        {tags.data && tags.data.people.length > 0 && (
          <ul>
            {tags.data.people.map((p) => (
              <li key={p.who}>
                <button type="button" onClick={() => props.onSearch(p.who)}>
                  <span>{p.who}</span>
                  <small>
                    {p.released} of {p.pictures} released
                  </small>
                </button>
                {p.blocked.length > 0 && (
                  <small className="problem">Blocked: {p.blocked.join(", ")}</small>
                )}
              </li>
            ))}
          </ul>
        )}
      </details>
    </>
  );
};
