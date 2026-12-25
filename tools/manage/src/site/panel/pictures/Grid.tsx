// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Choose's two views, which show what helps decide what goes up and nothing that is filled in
 * later: the Grid (the default), a tile for each picture with its tick, its stars, its camera,
 * where it lives and its name on hover and focus; and the List, a line for each with its day and
 * tags beside. A picture off the site is dimmed, its tick's hover saying why. A tile or line is
 * selected by a click on it; its picture opens from its thumbnail.
 *
 * Both draw only the pages near the screen.
 *
 * @module
 */

import { memo, useRef } from "react";
import { useDock } from "../kit/dock.ts";
import { Icon } from "../kit/icons.tsx";
import { Hint, Where } from "../kit/parts.tsx";
import { nameOf } from "./model.ts";
import {
  type Calls,
  GroupHead,
  isCover,
  type Item,
  Marks,
  PictureTick,
  rowPick,
  SelectShown,
  Stars,
  Thumbnail,
  type ViewProps,
} from "./parts.tsx";
import { useRowKeys } from "./select.ts";
import { cameraOf, keywordsOf, tagsOf, timeOf } from "./shape.ts";
import { Page, pagesOf } from "./window.tsx";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** A tag count, its tags on hover. */
const TagCount = ({ item }: { readonly item: Item }) => {
  const tags = tagsOf(item.picture);
  const words = [...tags.map((t) => `${W[t.group]}: ${t.name}`), ...keywordsOf(item.picture)];
  return words.length ? (
    <Hint text={words.join(" · ")} className="pw-tag-count">
      <Icon name="tag" />
      <span>{words.length}</span>
    </Hint>
  ) : null;
};

/** One tile. */
const Tile = memo(
  ({
    item,
    selected,
    cover,
    ticks,
    calls,
  }: {
    readonly item: Item;
    readonly selected: boolean;
    readonly cover: boolean;
    readonly ticks: boolean;
    readonly calls: Calls;
  }) => {
    const p = item.picture;
    const name = nameOf(p);
    return (
      <li
        className="pw-tile"
        data-row=""
        aria-label={name}
        data-selected={selected || undefined}
        data-off={item.state.on ? undefined : true}
        {...rowPick(p.id, calls)}
      >
        <Thumbnail
          picture={p}
          className="tile"
          selected={selected}
          onPick={(how) => calls.onPick(p.id, how)}
          onOpen={() => calls.onOpen(p.id)}
        />
        <span className="pw-tile-tick">
          <PictureTick item={item} ticks={ticks} onTick={(on) => calls.onTick([p.id], on)} />
        </span>
        <span className="pw-tile-name" aria-hidden="true">
          {name}
        </span>
        {cover ? (
          <span className="pw-tile-cover" title={W.cover}>
            <Icon name="star" />
            <span className="vh">{W.cover}</span>
          </span>
        ) : null}
        <span className="pw-tile-foot">
          <Stars n={p.facts.rating} />
          <TagCount item={item} />
          <span className="pw-bar-gap" />
          <Where at={item.state.lives} />
        </span>
        <small className="pw-tile-camera">{cameraOf(p) ?? ""}</small>
        <span className="pw-tile-marks">
          <Marks state={item.state} choose />
        </span>
      </li>
    );
  },
);

/** One line of Choose's list. */
const Line = memo(
  ({
    item,
    selected,
    cover,
    ticks,
    calls,
    dated,
  }: {
    readonly item: Item;
    readonly selected: boolean;
    readonly cover: boolean;
    readonly ticks: boolean;
    readonly calls: Calls;
    readonly dated: boolean;
  }) => {
    const p = item.picture;
    return (
      <li
        className="pw-row pw-pick-row"
        data-row=""
        aria-label={nameOf(p)}
        data-selected={selected || undefined}
        data-off={item.state.on ? undefined : true}
        {...rowPick(p.id, calls)}
      >
        <PictureTick item={item} ticks={ticks} onTick={(on) => calls.onTick([p.id], on)} />
        <Thumbnail
          picture={p}
          className="sm"
          selected={selected}
          onOpen={() => calls.onOpen(p.id)}
        />
        <span className="pw-row-body">
          <span className="pw-row-top">
            <b className="pw-file">{nameOf(p)}</b>
            <Where at={item.state.lives} />
            <Marks state={item.state} choose />
            {cover ? (
              <span className="pw-line-cover" title={W.cover}>
                <Icon name="star" />
                <span className="vh">{W.cover}</span>
              </span>
            ) : null}
            <span className="pw-bar-gap" />
            <small>{timeOf(p, dated ? "whole" : "short")}</small>
          </span>
          <span className="pw-row-more">
            <Stars n={p.facts.rating} />
            <TagCount item={item} />
            <span className="pw-bar-gap" />
            <small>{cameraOf(p) ?? ""}</small>
          </span>
        </span>
      </li>
    );
  },
);

/** Choose's view: the Grid, or the List. */
export const ChooseView = ({
  list,
  props,
}: {
  readonly list: boolean;
  readonly props: ViewProps;
}) => {
  const dock = useDock();
  const box = useRef<HTMLElement>(null);
  useRowKeys(box);
  const guess = list ? 56 : dock === "panel" ? 140 : 160;
  const per = list ? 1 : dock === "panel" ? 3 : dock === "wide" ? 5 : 8;
  return (
    <section
      ref={box}
      className={list ? "pw-list pw-choose-list" : "pw-grid-view"}
      data-dock={dock}
      aria-label={W.chooseList}
    >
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
            tools={[]}
            tick={props.ticks}
          />
          {pagesOf(g.items).map((page, i) => (
            <Page
              // oxlint-disable-next-line react/no-array-index-key -- a page is its place in the group
              key={i}
              as="ul"
              className={list ? "pw-rows" : "pw-tiles"}
              guess={Math.ceil(page.length / per) * guess}
              keep={page.some((x) => x.picture.id === props.open || x.picture.id === props.back)}
            >
              {() =>
                page.map((x) =>
                  list ? (
                    <Line
                      key={x.picture.id}
                      item={x}
                      selected={props.selected.has(x.picture.id)}
                      cover={isCover(x.picture, props.covers)}
                      ticks={props.ticks}
                      calls={props.calls}
                      dated={props.dated}
                    />
                  ) : (
                    <Tile
                      key={x.picture.id}
                      item={x}
                      selected={props.selected.has(x.picture.id)}
                      cover={isCover(x.picture, props.covers)}
                      ticks={props.ticks}
                      calls={props.calls}
                    />
                  ),
                )
              }
            </Page>
          ))}
        </section>
      ))}
    </section>
  );
};
