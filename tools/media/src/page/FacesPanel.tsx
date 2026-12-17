// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { answer, api, type Face, type Previewed } from "./api.ts";

/** The groups a face's pictures can be tagged under. */
const GROUPS = [
  ["who", "Who"],
  ["what", "What"],
  ["scene", "Scene"],
] as const;

/** The tag a face suggests: the Who path it already goes by, else its own name. */
const suggested = (face: Face): string => face.paths[0] ?? face.name;

/**
 * Faces in bulk: every name Lightroom's face regions give across the library, and for one, a tag
 * for every picture it's in that lacks it, previewed a picture at a time to check before writing.
 */
export const FacesPanel = (props: { readonly onPreview: (preview: Previewed) => void }) => {
  const [open, setOpen] = useState(false);
  const faces = useQuery({
    queryKey: ["faces"],
    queryFn: () => answer(api.faces.$get()),
    enabled: open,
  });
  const [picked, setPicked] = useState<Face | undefined>(undefined);
  const [group, setGroup] = useState<string>("who");
  const [tag, setTag] = useState("");
  const review = useMutation({
    mutationFn: (face: Face) =>
      answer(api.faces.tag.$post({ json: { name: face.name, tag: `${group}|${tag.trim()}` } })),
    onSuccess: props.onPreview,
  });
  const pick = (face: Face): void => {
    setPicked(face);
    setGroup("who");
    setTag(suggested(face));
    review.reset();
  };
  const left = picked?.untagged.length ?? 0;
  return (
    <details className="faces-panel" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Faces</summary>
      <p className="muted">Tag every picture a face is in, then check each one in the review.</p>
      {faces.isPending && open && <p className="muted">Reading the faces…</p>}
      {faces.error && <p className="problem">{faces.error.message}</p>}
      {faces.data?.length === 0 && <p className="muted">Lightroom names no faces here.</p>}
      <ul className="face-list">
        {faces.data?.map((f) => (
          <li key={f.name}>
            <button type="button" aria-pressed={picked?.name === f.name} onClick={() => pick(f)}>
              <span>{f.name}</span>
              <small className="muted">
                {f.untagged.length ? `${f.untagged.length} to tag` : "all tagged"}
              </small>
            </button>
          </li>
        ))}
      </ul>
      {picked && (
        <form
          className="face-tag"
          onSubmit={(e) => {
            e.preventDefault();
            review.mutate(picked);
          }}
        >
          <label>
            Group
            <select value={group} onChange={(e) => setGroup(e.target.value)}>
              {GROUPS.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tag as
            <input
              value={tag}
              list="face-paths"
              placeholder="Family|Ana"
              onChange={(e) => setTag(e.target.value)}
            />
          </label>
          <datalist id="face-paths">
            {[...picked.paths, picked.name].map((p) => (
              <option key={p} value={p} aria-label={p} />
            ))}
          </datalist>
          {group === "who" && (
            <p className="muted">
              A public picture that names someone under Who needs a model release.
            </p>
          )}
          <button
            type="submit"
            className="btn btn--primary btn--sm"
            disabled={!left || !tag.trim() || review.isPending}
          >
            {left
              ? `Review ${left} ${left === 1 ? "picture" : "pictures"}`
              : "Every picture has it"}
          </button>
          {review.error && <p className="problem">{review.error.message}</p>}
        </form>
      )}
    </details>
  );
};
