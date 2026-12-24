// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The List view: every picture filled in as you scroll. At the Panel width each picture is one
 * compact row (tick, picture, name and state, time, words, place and two tags); wider, a table
 * with a column for each field, typed into directly; at Full every column, with the picture open
 * in the drawer beside it. At Wide a picture opens in place, under its line.
 *
 * @module
 */

import { Fragment, useEffect, useRef, useState } from "react";
import { useDock } from "../kit/dock.ts";
import { Tip } from "../kit/parts.tsx";
import { GearCell, PlaceCell, TagsBox, TimeCell, WordsBox } from "./Cells.tsx";
import { nameOf } from "./model.ts";
import {
  type BulkTool,
  GroupHead,
  type Item,
  Name,
  PictureTick,
  Thumbnail,
  toggled,
  type ViewProps,
} from "./parts.tsx";
import { cameraOf, wordsOf } from "./shape.ts";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** The tools a group's head offers. */
export const GROUP_TOOLS: readonly BulkTool[] = ["shift", "place", "tags"];

/** The pictures in the order the view shows them, for a Shift-click's run. */
const orderOf = (props: ViewProps): string[] =>
  props.groups.flatMap((g) => g.items.map((x) => x.picture.id));

/** A picture's compact row, at the Panel width. */
const Row = ({
  item,
  props,
  onSelect,
}: {
  readonly item: Item;
  readonly props: ViewProps;
  readonly onSelect: (range: boolean) => void;
}) => {
  const p = item.picture;
  const name = nameOf(p);
  const g = props.guesses.get(p.id);
  const needs = item.state.needs;
  const selected = props.selected.has(p.id);
  return (
    <li
      className="pw-row"
      data-selected={selected || undefined}
      data-off={item.state.on ? undefined : true}
      data-open={props.open === p.id || undefined}
    >
      <PictureTick item={item} ticks={props.ticks} onTick={(on) => props.onTick([p.id], on)} />
      <Thumbnail
        picture={p}
        className="sm"
        selected={selected}
        onSelect={onSelect}
        onOpen={() => props.onOpen(p.id)}
      />
      <div className="pw-row-body">
        <p className="pw-row-top">
          <Name item={item} />
          <span className="pw-bar-gap" />
          <TimeCell
            picture={p}
            guess={g?.time}
            needed={needs.includes("time") || needs.includes("zone")}
            how="short"
            onAccept={props.onAccept}
          />
        </p>
        {props.wantsAlt ? (
          <WordsBox
            name={name}
            value={wordsOf(p)}
            needed={needs.includes("words")}
            onSave={(v) =>
              props.onEdit([p.id])(
                W.wordsSet(name),
                v.trim() ? { set: { alt: v.trim() } } : { clear: ["alt"] },
              )
            }
          />
        ) : null}
        <p className="pw-row-more">
          <PlaceCell
            picture={p}
            guess={g?.place}
            needed={needs.includes("place")}
            short
            onAccept={props.onAccept}
          />
          <TagsBox picture={p} name={name} limit={2} onEdit={props.onEdit([p.id])} />
        </p>
      </div>
    </li>
  );
};

/** A picture's line in the table, at Wide and Full. */
const Line = ({
  item,
  props,
  full,
  onSelect,
}: {
  readonly item: Item;
  readonly props: ViewProps;
  readonly full: boolean;
  readonly onSelect: (range: boolean) => void;
}) => {
  const p = item.picture;
  const name = nameOf(p);
  const g = props.guesses.get(p.id);
  const needs = item.state.needs;
  const selected = props.selected.has(p.id);
  const edit = props.onEdit([p.id]);
  return (
    <tr
      className="pw-line"
      data-selected={selected || undefined}
      data-off={item.state.on ? undefined : true}
      data-open={props.open === p.id || undefined}
    >
      <td className="pw-c-tick">
        <PictureTick item={item} ticks={props.ticks} onTick={(on) => props.onTick([p.id], on)} />
      </td>
      <td className="pw-c-thumb">
        <Thumbnail
          picture={p}
          className="sm"
          selected={selected}
          onSelect={onSelect}
          onOpen={() => props.onOpen(props.open === p.id ? undefined : p.id)}
        />
      </td>
      <th scope="row" className="pw-c-name">
        <Name item={item} small={cameraOf(p)} />
      </th>
      {props.wantsAlt ? (
        <td className="pw-c-words">
          <WordsBox
            name={name}
            value={wordsOf(p)}
            needed={needs.includes("words")}
            onSave={(v) =>
              edit(W.wordsSet(name), v.trim() ? { set: { alt: v.trim() } } : { clear: ["alt"] })
            }
          />
        </td>
      ) : null}
      <td className="pw-c-place">
        <PlaceCell
          picture={p}
          guess={g?.place}
          needed={needs.includes("place")}
          short={!full}
          onAccept={props.onAccept}
        />
      </td>
      <td className="pw-c-time">
        <TimeCell
          picture={p}
          guess={g?.time}
          needed={needs.includes("time") || needs.includes("zone")}
          how={props.dated ? "whole" : "zone"}
          onAccept={props.onAccept}
        />
      </td>
      {full ? (
        <>
          <td className="pw-c-tags">
            <TagsBox picture={p} name={name} groups={["what"]} addTo="what" onEdit={edit} />
          </td>
          <td className="pw-c-tags">
            <TagsBox picture={p} name={name} groups={["scene"]} addTo="scene" onEdit={edit} />
          </td>
          <td className="pw-c-tags">
            <TagsBox picture={p} name={name} groups={["who"]} addTo="who" onEdit={edit} />
          </td>
          <td className="pw-c-gear">
            <GearCell picture={p} />
          </td>
        </>
      ) : (
        <td className="pw-c-tags">
          <TagsBox picture={p} name={name} limit={3} onEdit={edit} />
        </td>
      )}
    </tr>
  );
};

/** The table's head row. */
const Head = ({ full, wantsAlt }: { readonly full: boolean; readonly wantsAlt: boolean }) => (
  <thead>
    <tr>
      <th scope="col" className="pw-c-tick">
        <Tip icon="check" text={W.goesOn} />
      </th>
      <th scope="col" className="pw-c-thumb">
        <span className="vh">{W.picture}</span>
      </th>
      <th scope="col" className="pw-c-name">
        {W.picture}
      </th>
      {wantsAlt ? (
        <th scope="col" className="pw-c-words">
          {W.words}
          <Tip text={W.wordsHow} />
        </th>
      ) : null}
      <th scope="col" className="pw-c-place">
        {W.place}
      </th>
      <th scope="col" className="pw-c-time">
        {W.time}
      </th>
      {full ? (
        <>
          <th scope="col" className="pw-c-tags">
            {W.what}
          </th>
          <th scope="col" className="pw-c-tags">
            {W.scene}
          </th>
          <th scope="col" className="pw-c-tags">
            {W.who}
          </th>
          <th scope="col" className="pw-c-gear">
            {W.gear}
          </th>
        </>
      ) : (
        <th scope="col" className="pw-c-tags">
          {W.tags}
        </th>
      )}
    </tr>
  </thead>
);

/** The List view, for the panel's width. */
/** The width a table needs for a column per tag group and Gear, in px. */
const ROOMY = 1100;

/** The width below which a table cuts its names short: rows instead, as at the Panel width. */
const TIGHT = 800;

/** A box's width as it changes, once it is drawn; none known before (or without the observer). */
const useWidth = (box: HTMLElement | null): number => {
  const [width, setWidth] = useState(Number.POSITIVE_INFINITY);
  useEffect(() => {
    if (!box || typeof ResizeObserver === "undefined") return undefined;
    const seen = new ResizeObserver(([e]) => {
      if (e) setWidth(e.contentRect.width);
    });
    seen.observe(box);
    return () => seen.disconnect();
  }, [box]);
  return width;
};

export const List = (props: ViewProps) => {
  const dock = useDock();
  const last = useRef<string>(undefined);
  const order = orderOf(props);
  const select = (id: string) => (range: boolean) => {
    props.onSelect(toggled(props.selected, id, order, range, last.current));
    last.current = id;
  };
  // Every column at Full, given the room; with the drawer open beside them, its fields stand in
  // for the tags.
  // Rows where a table would be too tight, as at the Panel width.
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const width = useWidth(box);
  const full = dock === "full" && !props.drawer && width >= ROOMY;
  if (dock === "panel" || width < TIGHT)
    return (
      <div ref={setBox} className="pw-list" data-dock={dock}>
        {props.groups.map((g) => (
          <section key={g.key} className="pw-group" aria-label={g.title}>
            <GroupHead
              group={g}
              selected={props.selected}
              onSelect={props.onSelect}
              onTool={props.onGroupTool}
              tools={GROUP_TOOLS}
            />
            <ul className="pw-rows">
              {g.items.map((x) => (
                <Fragment key={x.picture.id}>
                  <Row item={x} props={props} onSelect={select(x.picture.id)} />
                  {/* At Wide, a picture opens in place under its row. */}
                  {dock === "wide" && props.open === x.picture.id ? (
                    <li className="pw-inline">{props.one(x.picture.id)}</li>
                  ) : null}
                </Fragment>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  const columns = (props.wantsAlt ? 7 : 6) + (full ? 3 : 0);
  return (
    <div ref={setBox} className="pw-list" data-dock={dock}>
      <table className={full ? "pw-table full" : "pw-table"}>
        <Head full={full} wantsAlt={props.wantsAlt} />
        {props.groups.map((g) => (
          <tbody key={g.key} aria-label={g.title}>
            <tr className="pw-group-row">
              <td colSpan={columns}>
                <GroupHead
                  group={g}
                  selected={props.selected}
                  onSelect={props.onSelect}
                  onTool={props.onGroupTool}
                  tools={GROUP_TOOLS}
                />
              </td>
            </tr>
            {g.items.map((x) => (
              <Fragment key={x.picture.id}>
                <Line item={x} props={props} full={full} onSelect={select(x.picture.id)} />
                {dock === "wide" && props.open === x.picture.id ? (
                  <tr className="pw-inline">
                    <td colSpan={columns}>{props.one(x.picture.id)}</td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
};
