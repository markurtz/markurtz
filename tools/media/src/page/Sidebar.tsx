// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { answer, api, type FolderView } from "./api.ts";
import { lastName } from "./model.ts";

/** The library as the server gives it. */
interface LibraryView {
  readonly folders: readonly string[];
  readonly timeline: readonly string[];
  /** Library folders that aren't there now, such as on a drive that is unplugged. */
  readonly gone: readonly string[];
  readonly dev: boolean;
}

/** A list of paths with a box to add one and a button to take each out. */
const Paths = (props: {
  readonly name: string;
  readonly paths: readonly string[];
  readonly placeholder: string;
  readonly onChange: (paths: string[]) => void;
  readonly error?: string | undefined;
  /** Asks the system's folder picker for one to add. */
  readonly onPick?: () => void;
}) => {
  const [adding, setAdding] = useState("");
  const add = (e: FormEvent): void => {
    e.preventDefault();
    if (adding.trim()) props.onChange([...props.paths, adding.trim()]);
    setAdding("");
  };
  return (
    <>
      <ul className="paths">
        {props.paths.map((p) => (
          <li key={p} title={p}>
            <span>{lastName(p)}</span>
            <button
              type="button"
              aria-label={`Take ${lastName(p)} out of the ${props.name}`}
              onClick={() => props.onChange(props.paths.filter((x) => x !== p))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={add}>
        <input
          aria-label={`Add to the ${props.name}`}
          placeholder={props.placeholder}
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
        />
      </form>
      {props.onPick && (
        <button type="button" className="btn btn--sm" onClick={props.onPick}>
          Choose folders…
        </button>
      )}
      {props.error && <p className="problem">{props.error}</p>}
    </>
  );
};

/** Items or galleries: picking one shows where the folder's files stand with it. */
const Places = (props: {
  readonly title: string;
  readonly every?: string;
  readonly paths: readonly string[];
  readonly item: string;
  readonly onItem: (item: string) => void;
}) => (
  <section>
    <h2>{props.title}</h2>
    <ul className="items">
      {props.every && (
        <li>
          <button type="button" aria-current={props.item === ""} onClick={() => props.onItem("")}>
            {props.every}
          </button>
        </li>
      )}
      {props.paths.map((p) => (
        <li key={p}>
          <button
            type="button"
            aria-current={props.item === p}
            onClick={() => props.onItem(props.item === p ? "" : p)}
            title={p}
          >
            {p.slice(p.indexOf("/") + 1)}
          </button>
        </li>
      ))}
    </ul>
  </section>
);

export const Sidebar = (props: {
  readonly library: LibraryView | undefined;
  readonly folder: string | undefined;
  readonly onFolder: (folder: string) => void;
  readonly item: string;
  readonly onItem: (item: string) => void;
  readonly view: FolderView | undefined;
  /** Picks the picture a file is in, by the file's path, as a duplicate's line does. */
  readonly onPick: (file: string) => void;
  /** More panels, below the library's. */
  readonly children?: ReactNode;
}) => {
  const queries = useQueryClient();
  const tree = useQuery({ queryKey: ["tree"], queryFn: () => answer(api.tree.$get()) });
  const items = useQuery({ queryKey: ["items"], queryFn: () => answer(api.items.$get()) });
  const save = useMutation({
    mutationFn: (library: { folders: string[]; timeline: string[] }) =>
      answer(api.library.$put({ json: library })),
    onSuccess: (library) => {
      queries.setQueryData(["library"], library);
      void queries.invalidateQueries({ queryKey: ["tree"] });
    },
  });
  const { library, view } = props;
  const add = (folders: readonly string[]): void =>
    save.mutate({ folders: [...folders], timeline: [...(library?.timeline ?? [])] });
  const pick = useMutation({
    mutationFn: () => answer(api["pick-folders"].$post()),
    onSuccess: ({ paths }) => {
      const had = library?.folders ?? [];
      const added = paths.filter((p) => !had.includes(p));
      if (added.length) add([...had, ...added]);
    },
  });
  const problems = [
    ...(library?.gone.map((f) => `${f} isn't there: is its drive plugged in?`) ?? []),
    ...(view
      ? [
          ...view.problems,
          ...view.absent.map((m) => `${m.name}: ${m.to} has it, this folder doesn't`),
          ...view.unsure,
          ...view.kept,
        ]
      : []),
  ];
  return (
    <nav className="side" aria-label="Library">
      <section>
        <h2>Folders</h2>
        {tree.data?.map(({ root, folders }) => (
          <ul key={root} className="tree">
            {folders.map((f) => (
              <li key={f.path}>
                <button
                  type="button"
                  aria-current={props.folder === f.path}
                  style={{
                    paddingInlineStart: `${(f.name ? f.name.split("/").length : 0) + 0.5}em`,
                  }}
                  onClick={() => props.onFolder(f.path)}
                  title={f.path}
                >
                  <span>{f.name ? lastName(f.name) : lastName(root)}</span>
                  {f.files > 0 && <small>{f.files}</small>}
                </button>
              </li>
            ))}
          </ul>
        ))}
        <details>
          <summary>Library folders and timelines</summary>
          <Paths
            name="library"
            paths={library?.folders ?? []}
            placeholder="Add a folder: ~/Pictures/Trips"
            onChange={add}
            onPick={() => pick.mutate()}
            error={save.error?.message ?? pick.error?.message}
          />
          <Paths
            name="timelines"
            paths={library?.timeline ?? []}
            placeholder="Add a Timeline.json"
            onChange={(timeline) =>
              save.mutate({ folders: [...(library?.folders ?? [])], timeline })
            }
          />
        </details>
      </section>
      <Places
        title="Items"
        every="Every item"
        paths={items.data?.items.map((i) => i.path) ?? []}
        item={props.item}
        onItem={props.onItem}
      />
      <Places
        title="Galleries"
        paths={items.data?.galleries.map((g) => `studio/clients/${g}`) ?? []}
        item={props.item}
        onItem={props.onItem}
      />
      {problems.length > 0 && (
        <section>
          <h2>Problems</h2>
          <ul className="problems">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>
      )}
      {view && view.duplicates.length > 0 && (
        <section>
          <h2>Duplicates</h2>
          <ul className="problems">
            {view.duplicates.map((d) => (
              <li key={d.fingerprint}>
                <button
                  type="button"
                  className="link"
                  title={d.files.join("\n")}
                  onClick={() =>
                    props.onPick(d.files.find((f) => f.startsWith(`${view.folder}/`)) ?? "")
                  }
                >
                  {d.files.map(lastName).join(", ")}: the same pixels
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {props.children}
    </nav>
  );
};
