// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RefObject } from "react";
import mark from "../../../../apps/web/src/assets/mark/mark.svg";
import { answer, api } from "./api.ts";
import { type Filter, GROUPS, label } from "./model.ts";

/** How the middle shows the stacks. */
export type View = "grid" | "list" | "map" | "timeline";

/** The views, in the order the bar shows them. */
const VIEWS: readonly View[] = ["grid", "list", "map", "timeline"];

export const TopBar = (props: {
  readonly filter: Filter;
  readonly onFilter: (f: Filter) => void;
  readonly view: View;
  readonly onView: (v: View) => void;
  readonly dev: boolean;
  readonly search: RefObject<HTMLInputElement | null>;
  readonly count: number;
  readonly total: number;
  readonly selected: number;
}) => {
  const queries = useQueryClient();
  const dev = useMutation({
    mutationFn: (on: boolean) => answer(api.dev.$put({ json: { dev: on } })),
    onSuccess: (library) => {
      queries.setQueryData(["library"], library);
      void queries.invalidateQueries({ queryKey: ["folder"] });
      void queries.invalidateQueries({ queryKey: ["items"] });
    },
  });
  const { filter, onFilter } = props;
  return (
    <header className="top">
      <span className="lockup">
        <img className="mk" src={mark} width="28" height="28" alt="" />
        <span className="vh">markurtz media</span>
        <span aria-hidden="true">
          mar<span className="lockup-k">k</span>urtz <span className="lockup-app">media</span>
        </span>
      </span>
      <input
        ref={props.search}
        type="search"
        placeholder="Search names, words, tags, places  /"
        aria-label="Search"
        value={filter.words}
        onChange={(e) => onFilter({ ...filter, words: e.target.value })}
      />
      <select
        aria-label="Status"
        value={filter.status}
        onChange={(e) => onFilter({ ...filter, status: e.target.value })}
      >
        <option value="">Every status</option>
        {GROUPS.map((g) => (
          <optgroup key={g.group} label={g.name}>
            <option value={g.group}>All {g.name.toLowerCase()}</option>
            {g.statuses.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <label className="dev-switch">
        <input
          type="checkbox"
          checked={filter.noAlt === true}
          onChange={(e) => onFilter({ ...filter, noAlt: e.target.checked })}
        />
        No alt text
      </label>
      <span className="count">
        {props.count === props.total ? props.total : `${props.count} of ${props.total}`}
        {props.selected > 1 ? `, ${props.selected} selected` : ""}
      </span>
      <nav className="views" aria-label="View">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={props.view === v}
            onClick={() => props.onView(v)}
          >
            {label(v)}
          </button>
        ))}
      </nav>
      <label className="dev-switch">
        <input
          type="checkbox"
          checked={props.dev}
          disabled={dev.isPending}
          onChange={(e) => dev.mutate(e.target.checked)}
        />
        Dev
      </label>
    </header>
  );
};
