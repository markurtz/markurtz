// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Fill in's List: the ticked pictures, filled in as you scroll. At the Panel width each picture is
 * one compact row (picture, name and marks, its menu, time, words, place and tags); wider, a table
 * with a column for each field, each typed into or opened in place: Wide has Picture, Words,
 * Place, Time and Tags; Full adds What, Scene, Who and Gear as columns, with the picture open in
 * the drawer beside the table. At Wide a picture opens in place, under its line.
 *
 * There is no tick here: Untick is in each picture's menu. A row is selected by a click on it, and
 * is one stop for Tab, with the arrows inside. Only the pages near the screen are drawn.
 *
 * @module
 */

import { Fragment, memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useDock } from "../kit/dock.ts";
import { Menu } from "../kit/parts.tsx";
import { GearCell, PlaceCell, TagsBox, TimeCell, WordsBox } from "./Cells.tsx";
import type { Editors } from "./editors.tsx";
import { nameOf } from "./model.ts";
import {
  type BulkTool,
  type Calls,
  GroupHead,
  type Item,
  Name,
  rowPick,
  SelectShown,
  Thumbnail,
  type ViewProps,
} from "./parts.tsx";
import { useRowKeys } from "./select.ts";
import { cameraOf, type Guesses, wordsOf } from "./shape.ts";
import { Page, pagesOf } from "./window.tsx";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** The tools a group's head offers. */
export const GROUP_TOOLS: readonly BulkTool[] = ["shift", "place", "tags"];

/** What a row is given besides its picture: drawn again only when one of these changes. */
interface RowProps {
  readonly item: Item;
  readonly selected: boolean;
  readonly open: boolean;
  readonly guess: ReturnType<Guesses["get"]>;
  readonly calls: Calls;
  readonly editors: Editors;
  readonly wantsAlt: boolean;
  readonly dated: boolean;
}

/** A picture's menu in Fill in: open it, or take it off the site. */
const RowMenu = ({ item, calls }: { readonly item: Item; readonly calls: Calls }) => {
  const id = item.picture.id;
  return (
    <Menu
      label={W.pictureMenu(nameOf(item.picture))}
      items={[
        { label: W.openPicture, icon: "image", onPick: () => calls.onOpen(id) },
        ...(item.state.canTick
          ? [{ label: W.untick, icon: "off" as const, onPick: () => calls.onTick([id], false) }]
          : []),
      ]}
    />
  );
};

/** Words, kept for Publish as an edit of the picture's files. */
const Words = ({ item, calls }: { readonly item: Item; readonly calls: Calls }) => {
  const p = item.picture;
  const name = nameOf(p);
  return (
    <WordsBox
      name={name}
      value={wordsOf(p)}
      needed={item.state.needs.includes("words")}
      onSave={(v) =>
        calls.onEdit([p.id])(
          W.wordsSet(name),
          v.trim() ? { set: { alt: v.trim() } } : { clear: ["alt"] },
        )
      }
    />
  );
};

/** A picture's compact row, at the Panel width. */
const Row = memo(({ item, selected, open, guess, calls, editors, wantsAlt }: RowProps) => {
  const p = item.picture;
  const needs = item.state.needs;
  return (
    <li
      className="pw-row"
      data-row=""
      aria-label={nameOf(p)}
      data-selected={selected || undefined}
      data-open={open || undefined}
      {...rowPick(p.id, calls)}
    >
      <Thumbnail
        picture={p}
        className="sm"
        selected={selected}
        onOpen={() => calls.onOpen(open ? undefined : p.id)}
      />
      <div className="pw-row-body">
        <div className="pw-row-top">
          <Name item={item} />
          <span className="pw-bar-gap" />
          <TimeCell
            picture={p}
            guess={guess?.time}
            needed={needs.includes("time") || needs.includes("zone")}
            how="short"
            onAccept={calls.onAccept}
            editor={(close) => editors.time(p.id, close)}
          />
          <RowMenu item={item} calls={calls} />
        </div>
        {wantsAlt ? <Words item={item} calls={calls} /> : null}
        <div className="pw-row-more">
          <PlaceCell
            picture={p}
            guess={guess?.place}
            needed={needs.includes("place")}
            short
            onAccept={calls.onAccept}
            editor={(close) => editors.place(p.id, close)}
          />
          <TagsBox picture={p} name={nameOf(p)} limit={2} onEdit={calls.onEdit([p.id])} />
        </div>
      </div>
    </li>
  );
});

/** A picture's line in the table, at Wide and Full. */
const Line = memo(
  ({
    item,
    selected,
    open,
    guess,
    calls,
    editors,
    wantsAlt,
    dated,
    full,
  }: RowProps & { readonly full: boolean }) => {
    const p = item.picture;
    const name = nameOf(p);
    const needs = item.state.needs;
    const edit = calls.onEdit([p.id]);
    return (
      <tr
        className="pw-line"
        data-row=""
        aria-label={name}
        data-selected={selected || undefined}
        data-open={open || undefined}
        {...rowPick(p.id, calls)}
      >
        <td className="pw-c-menu">
          <RowMenu item={item} calls={calls} />
        </td>
        <th scope="row" className="pw-c-name">
          <span className="pw-c-pic">
            <Thumbnail
              picture={p}
              className="sm"
              selected={selected}
              onOpen={() => calls.onOpen(open ? undefined : p.id)}
            />
            <Name item={item} small={full ? undefined : cameraOf(p)} />
          </span>
        </th>
        {wantsAlt ? (
          <td className="pw-c-words">
            <Words item={item} calls={calls} />
          </td>
        ) : null}
        <td className="pw-c-place">
          <PlaceCell
            picture={p}
            guess={guess?.place}
            needed={needs.includes("place")}
            onAccept={calls.onAccept}
            editor={(close) => editors.place(p.id, close)}
          />
        </td>
        <td className="pw-c-time">
          <TimeCell
            picture={p}
            guess={guess?.time}
            needed={needs.includes("time") || needs.includes("zone")}
            how={dated ? "whole" : "zone"}
            onAccept={calls.onAccept}
            editor={(close) => editors.time(p.id, close)}
          />
        </td>
        {full ? (
          <>
            <td className="pw-c-tags">
              <TagsBox picture={p} name={name} groups={["what"]} keywords onEdit={edit} />
            </td>
            <td className="pw-c-tags">
              <TagsBox picture={p} name={name} groups={["scene"]} onEdit={edit} />
            </td>
            <td className="pw-c-tags">
              <TagsBox picture={p} name={name} groups={["who"]} onEdit={edit} />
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
  },
);

/** The table's head row: Select all shown, then a heading for each column. */
const Head = ({
  full,
  wantsAlt,
  props,
}: {
  readonly full: boolean;
  readonly wantsAlt: boolean;
  readonly props: ViewProps;
}) => (
  <thead>
    <tr>
      <th scope="col" className="pw-c-menu">
        <SelectShown
          groups={props.groups}
          selected={props.selected}
          onSelectAll={props.calls.onSelectAll}
        />
      </th>
      <th scope="col" className="pw-c-name">
        {W.picture}
      </th>
      {wantsAlt ? (
        <th scope="col" className="pw-c-words">
          {W.words}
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

/** The width a table needs for a column per tag group and Gear, in px. */
const ROOMY = 1100;

/** The width below which a table cuts its names short: rows instead, as at the Panel width. */
const TIGHT = 760;

/** A box's width as it changes, once it is drawn; none known before (or without the observer). */
const useWidth = (box: HTMLElement | null): number => {
  const [width, setWidth] = useState(Number.POSITIVE_INFINITY);
  // Measured before the first paint, so a narrow panel never shows the table for a moment.
  useLayoutEffect(() => {
    if (!box || typeof ResizeObserver === "undefined") return undefined;
    const now = box.getBoundingClientRect().width;
    // oxlint-disable-next-line react/set-state-in-effect -- the box's own width, read once drawn
    if (now > 0) setWidth(now);
    const seen = new ResizeObserver(([e]) => {
      if (e) setWidth(e.contentRect.width);
    });
    seen.observe(box);
    return () => seen.disconnect();
  }, [box]);
  return width;
};

/** A row's height, guessed before it is drawn, in px. */
const ROW_GUESS = 112;
const LINE_GUESS = 72;

/** Fill in's List. */
export const List = (props: ViewProps & { readonly editors: Editors }) => {
  const dock = useDock();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const keys = useRef<HTMLDivElement>(null);
  useRowKeys(keys);
  const width = useWidth(box);
  // Every column at Full; the drawer, when a picture is open beside the table, stands in for them.
  const full = dock === "full" && !props.drawer && width >= ROOMY;
  const rowProps = (x: Item): RowProps => ({
    item: x,
    selected: props.selected.has(x.picture.id),
    open: props.open === x.picture.id,
    guess: props.guesses.get(x.picture.id),
    calls: props.calls,
    editors: props.editors,
    wantsAlt: props.wantsAlt,
    dated: props.dated,
  });
  const ref = useCallback((el: HTMLDivElement | null): void => {
    setBox(el);
    keys.current = el;
  }, []);
  if (dock === "panel" || width < TIGHT)
    return (
      <section ref={ref} className="pw-list" data-dock={dock} aria-label={W.fillList}>
        <div className="pw-list-head">
          <SelectShown
            groups={props.groups}
            selected={props.selected}
            onSelectAll={props.calls.onSelectAll}
          />
          <span>{W.selectShown}</span>
        </div>
        {props.groups.map((g) => (
          <section key={g.key} className="pw-group" aria-label={g.title}>
            <GroupHead
              group={g}
              selected={props.selected}
              calls={props.calls}
              tools={GROUP_TOOLS}
            />
            {pagesOf(g.items).map((page, i) => (
              <Page
                // oxlint-disable-next-line react/no-array-index-key -- a page is its place in the group
                key={i}
                as="ul"
                className="pw-rows"
                guess={page.length * ROW_GUESS}
                keep={page.some((x) => x.picture.id === props.open || x.picture.id === props.back)}
              >
                {() =>
                  page.map((x) => (
                    <Fragment key={x.picture.id}>
                      <Row {...rowProps(x)} />
                      {/* At Wide, a picture opens in place under its row. */}
                      {dock === "wide" && props.open === x.picture.id ? (
                        <li className="pw-inline">{props.one(x.picture.id)}</li>
                      ) : null}
                    </Fragment>
                  ))
                }
              </Page>
            ))}
          </section>
        ))}
      </section>
    );
  const columns = (props.wantsAlt ? 6 : 5) + (full ? 3 : 0);
  return (
    <div ref={ref} className="pw-list" data-dock={dock}>
      <table className={full ? "pw-table full" : "pw-table"}>
        <caption className="vh">{W.fillList}</caption>
        <Head full={full} wantsAlt={props.wantsAlt} props={props} />
        {props.groups.map((g) =>
          pagesOf(g.items).map((page, i) => (
            <Page
              // oxlint-disable-next-line react/no-array-index-key -- a page is its place in the group
              key={`${g.key}:${i}`}
              as="tbody"
              guess={page.length * LINE_GUESS}
              keep={page.some((x) => x.picture.id === props.open || x.picture.id === props.back)}
              columns={columns}
            >
              {() => (
                <>
                  {i === 0 ? (
                    <tr className="pw-group-row">
                      <td colSpan={columns}>
                        <GroupHead
                          group={g}
                          selected={props.selected}
                          calls={props.calls}
                          tools={GROUP_TOOLS}
                        />
                      </td>
                    </tr>
                  ) : null}
                  {page.map((x) => (
                    <Fragment key={x.picture.id}>
                      <Line {...rowProps(x)} full={full} />
                      {dock === "wide" && props.open === x.picture.id ? (
                        <tr className="pw-inline">
                          <td colSpan={columns}>{props.one(x.picture.id)}</td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </>
              )}
            </Page>
          )),
        )}
      </table>
    </div>
  );
};
