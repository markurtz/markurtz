// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page's timeline as the site lays it out: a row per day (or part) and per section on the
 * rail, each a grid of three columns holding pictures, films and blocks at their widths. A picture
 * picks as in every view; a block or a section picks on the page, showing its tools. A block drags
 * by its handle: dropped on the left or right half of a picture it sits before or after it, on a
 * section's head or foot at its start or end, and in a written page before or after a block.
 *
 * @module
 */

import { type Cell, type ComposeItem, type Row } from "@markurtz/page-format/compose";
import type { At, Block, ItemRef, Width } from "@markurtz/page-format/schema";
import { type DragEvent, useState } from "react";
import { blocksOf } from "../../../app/page/edits.ts";
import type { Picture } from "../../api.ts";
import { MenuButton } from "../../shared/Menu.tsx";
import { pickOf, Thumb } from "../../shared/Tile.tsx";
import { useStore } from "../../store/store.ts";
import { Segmented } from "./Bar.tsx";
import { usePageView } from "./context.ts";
import { Markdown } from "./Markdown.tsx";
import {
  atWords,
  BLOCK_NAMES,
  blockPlaces,
  blockWords,
  dayWords,
  LOOK_NAMES,
  onSite,
  placesLine,
  placeWords,
  refWords,
  ruleWords,
  spanWords,
} from "./model.ts";

/** The kind of data a dragged block carries. */
const DRAG = "application/x-page-block";

/** The block being dragged, by id: drag events over a target can't read the data itself. */
let dragging: string | undefined;

/** Where a drop over an element lands: its first half or its second. */
const halfOf = (e: DragEvent<HTMLElement>): "first" | "second" => {
  const box = e.currentTarget.getBoundingClientRect();
  return e.clientX - box.left < box.width / 2 ? "first" : "second";
};

/** What a drop target does with a block, given which half it was dropped on. */
type DropTo = (half: "first" | "second", id: string) => void;

/** Makes an element a drop target for blocks, marking the half a block would go to. */
const useDrop = (to: DropTo | undefined) => {
  const [over, setOver] = useState<"first" | "second">();
  if (!to) return { over: undefined, props: {} };
  return {
    over,
    props: {
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (dragging === undefined) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(halfOf(e));
      },
      onDragLeave: () => setOver(undefined),
      onDrop: (e: DragEvent<HTMLElement>) => {
        e.preventDefault();
        setOver(undefined);
        const id = e.dataTransfer.getData(DRAG) || dragging;
        if (id) to(halfOf(e), id);
      },
    },
  };
};

/** Moves a block to a new place, as an edit. */
const useMoveBlock = () => {
  const { doc, page, finding } = usePageView();
  const names = (ref: ItemRef): string => refWords(ref, page.pictures);
  return {
    /** Ties a block to a picture: before or after it as shown (flipped newest first). */
    byItem: (id: string, ref: ItemRef, half: "first" | "second") => {
      const block = doc.now.layout.blocks.find((b) => b.id === id) as Block;
      const shownFirst = half === "first";
      const before = finding.sort === "newest" ? !shownFirst : shownFirst;
      const at: At = before ? { before: ref } : { after: ref };
      doc.edit({
        op: "block",
        title: `Move ${BLOCK_NAMES[block.type].toLowerCase()} ${atWords(at, names)}`,
        id,
        set: { at },
      });
    },
    /** Puts a block at a section's start or end. */
    toSection: (id: string, section: string, end: boolean) => {
      const block = doc.now.layout.blocks.find((b) => b.id === id) as Block;
      const at: At = end ? { end: section } : { start: section };
      doc.edit({
        op: "block",
        title: `Move ${BLOCK_NAMES[block.type].toLowerCase()} ${atWords(at, names)}`,
        id,
        set: { at },
      });
    },
    /** In a written page: puts a block just before or after another, in its place. */
    byBlock: (id: string, other: Block, after: boolean) => {
      if (id === other.id) return;
      const blocks = doc.now.layout.blocks.filter((b) => b.id !== id);
      const index = blocks.findIndex((b) => b.id === other.id) + (after ? 1 : 0);
      const block = doc.now.layout.blocks.find((b) => b.id === id) as Block;
      const title = `Move ${BLOCK_NAMES[block.type].toLowerCase()} ${after ? "after" : "before"} "${blockWords(other)}"`;
      // It joins the other's section, or the lead, as it is put among its blocks.
      doc.edit(
        { op: "move-block", title, id, index },
        ...(JSON.stringify(block.at) === JSON.stringify(other.at)
          ? []
          : [{ op: "block" as const, title, id, set: { at: other.at ?? null } }]),
      );
    },
  };
};

/** A picture or film in the grid: picks as a tile does; blocks drop beside it. */
const ItemCell = (props: { readonly cell: Extract<Cell, { kind: "item" }> }) => {
  const { page, doc } = usePageView();
  const [selected, store] = useStore((s) => s.selected);
  const move = useMoveBlock();
  // Every item the page composes is one of its pictures.
  const picture = page.pictures.get(props.cell.item.id) as Picture;
  const ref = props.cell.item.id;
  const sent = onSite(ref);
  const drop = useDrop(
    sent && doc.editable && doc.now.layout.flow === "time"
      ? (half, id) => move.byItem(id, ref, half)
      : undefined,
  );
  return (
    <div
      className="page-cell page-item"
      style={{ gridColumn: `span ${props.cell.width}` }}
      data-drop={drop.over}
      {...drop.props}
    >
      <button
        type="button"
        className="page-pic"
        aria-pressed={selected.has(picture.id)}
        aria-label={refWords(ref, page.pictures)}
        onClick={(e) => store.pick(picture.id, pickOf(e))}
      >
        <Thumb picture={picture} size="preview" />
        {props.cell.item.kind === "film" && <span className="page-badge">Film</span>}
        {!sent && <span className="page-badge page-badge--new">New</span>}
      </button>
    </div>
  );
};

/**
 * A place block as the page will draw it: its towns, in a line or as a route, with its look. One
 * whose pictures name no town shows nothing on the site, and says so here.
 */
const PlaceBody = (props: {
  readonly block: Extract<Block, { type: "place" }>;
  readonly near: readonly ComposeItem[];
}) => {
  const { doc, page } = usePageView();
  const { look } = props.block;
  const places = blockPlaces(props.block, doc.now.layout, page.items, props.near);
  return (
    <div className="page-place" data-look={look}>
      <span className="page-place-pin" aria-hidden="true" />
      {places.length ? (
        <span className="truncate">
          {placesLine(places, look === "route-line" || look === "route-map")}
        </span>
      ) : (
        <span className="muted truncate">
          No towns yet ({placeWords(props.block.places).toLowerCase()}): the site leaves it out
        </span>
      )}
      <small className="muted">{LOOK_NAMES[look]}</small>
    </div>
  );
};

/** The widths a block can take, in words. */
const WIDTHS: readonly (readonly [string, string])[] = [
  ["1", "1"],
  ["2", "2"],
  ["3", "3"],
];

/** A block in the grid: its words or places; picked, its tools. */
const BlockCell = (props: {
  readonly cell: Extract<Cell, { kind: "block" }>;
  readonly near: readonly ComposeItem[];
}) => {
  const { doc, picked, pick, open, page } = usePageView();
  const [selected] = useStore((s) => s.selected);
  const move = useMoveBlock();
  const { block } = props.cell;
  const name = BLOCK_NAMES[block.type];
  const on = picked === block.id;
  const written = doc.now.layout.flow === "written";
  const drop = useDrop(
    written && doc.editable ? (half, id) => move.byBlock(id, block, half === "second") : undefined,
  );
  // The one picture selected that is on the site, to move the block beside.
  const one = [...page.pictures].filter(([ref, p]) => onSite(ref) && selected.has(p.id));
  const by = one.length === 1 ? one[0]?.[0] : undefined;
  return (
    // A block drags by mouse; its Move menu and editor do the same by keys.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <article
      className="page-cell page-block"
      data-type={block.type}
      data-picked={on || undefined}
      data-drop={drop.over}
      style={{ gridColumn: `span ${props.cell.width}` }}
      aria-label={`${name}: ${blockWords(block)}`}
      draggable={doc.editable}
      onDragStart={(e) => {
        dragging = block.id;
        document.documentElement.dataset["pageDrag"] = "";
        e.dataTransfer.setData(DRAG, block.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragEnd={() => {
        dragging = undefined;
        delete document.documentElement.dataset["pageDrag"];
      }}
      {...drop.props}
    >
      <header>
        <button
          type="button"
          className="page-block-pick"
          aria-pressed={on}
          onClick={() => pick(on ? undefined : block.id)}
        >
          {doc.editable && <span className="page-grip" aria-hidden="true" />}
          <span>{name}</span>
          {block.width !== undefined && <small className="muted">· {block.width} wide</small>}
        </button>
      </header>
      {block.type === "place" ? (
        <PlaceBody block={block} near={props.near} />
      ) : block.type === "text" || block.type === "note" ? (
        <Markdown text={block.text} />
      ) : (
        <p className="muted">{blockWords(block)}</p>
      )}
      {on && doc.editable && (
        <footer className="page-tools">
          <Segmented
            small
            label="Width"
            value={String(props.cell.width)}
            options={WIDTHS}
            onPick={(w) =>
              doc.edit({
                op: "block",
                title: `${name} ${w} ${w === "1" ? "column" : "columns"} wide`,
                id: block.id,
                set: { width: Number(w) as Width },
              })
            }
          />
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => open({ kind: "block", block })}
          >
            Edit…
          </button>
          {!written && (
            <MenuButton
              label="Move"
              className="btn btn--sm"
              items={[
                {
                  label: "Before the picture selected",
                  help: by === undefined ? "Select one picture on the site first." : "",
                  disabled: by === undefined,
                  onSelect: () => move.byItem(block.id, by as ItemRef, "first"),
                },
                {
                  label: "After the picture selected",
                  disabled: by === undefined,
                  onSelect: () => move.byItem(block.id, by as ItemRef, "second"),
                },
              ]}
            >
              Move
            </MenuButton>
          )}
          <button
            type="button"
            className="btn btn--sm btn--danger"
            onClick={() => {
              pick(undefined);
              doc.edit({
                op: "remove-block",
                title: `Delete ${name.toLowerCase()} "${blockWords(block)}"`,
                id: block.id,
              });
            }}
          >
            Delete
          </button>
        </footer>
      )}
    </article>
  );
};

/** One cell of a row's grid. */
const CellView = (props: { readonly cell: Cell; readonly near: readonly ComposeItem[] }) =>
  props.cell.kind === "item" ? (
    <ItemCell cell={props.cell} />
  ) : (
    <BlockCell cell={props.cell} near={props.near} />
  );

/** The pictures and films of a row, for its place blocks' places nearby. */
const itemsOf = (cells: readonly Cell[]): ComposeItem[] =>
  cells.flatMap((c) => (c.kind === "item" ? [c.item] : []));

/** A section's head: its title, span and rule, its words; blocks drop here at its start. */
const SectionHead = (props: { readonly row: Extract<Row, { kind: "section" }> }) => {
  const { doc, picked, pick, open } = usePageView();
  const move = useMoveBlock();
  const { section } = props.row;
  const on = picked === section.id;
  const drop = useDrop(
    doc.editable ? (_h, id) => move.toSection(id, section.id, false) : undefined,
  );
  const span = spanWords(props.row.span);
  return (
    <header
      className="page-section-head"
      data-picked={on || undefined}
      data-drop={drop.over && "start"}
      {...drop.props}
    >
      <button
        type="button"
        className="page-section-pick"
        aria-pressed={on}
        onClick={() => pick(on ? undefined : section.id)}
      >
        <span className="page-section-title">{section.title ?? section.id}</span>
        {span && <small className="page-section-span">{span}</small>}
      </button>
      {section.rule && <small className="muted page-rule">{ruleWords(section.rule)}</small>}
      {section.text && <Markdown text={section.text} />}
      {on && doc.editable && (
        <div className="page-tools">
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => open({ kind: "section", section })}
          >
            Edit…
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => open({ kind: "new-block", type: "text", at: { start: section.id } })}
          >
            Add text at its start
          </button>
          <button
            type="button"
            className="btn btn--sm btn--danger"
            onClick={() =>
              blocksOf(doc.now.layout, section.id).length
                ? open({ kind: "remove-section", section })
                : doc.edit({
                    op: "remove-section",
                    title: `Delete section ${section.title ?? section.id}`,
                    id: section.id,
                  })
            }
          >
            Delete
          </button>
        </div>
      )}
    </header>
  );
};

/** Where blocks drop at a section's end. */
const SectionFoot = (props: { readonly id: string }) => {
  const { doc } = usePageView();
  const move = useMoveBlock();
  const drop = useDrop(doc.editable ? (_h, id) => move.toSection(id, props.id, true) : undefined);
  if (!doc.editable) return null;
  return (
    <div className="page-section-foot" data-drop={drop.over && "end"} {...drop.props}>
      <small className="muted">Drop a block here to end the section with it</small>
    </div>
  );
};

/** A row's name on the rail. */
const RailName = (props: { readonly row: Extract<Row, { kind: "group" }> }) => {
  const { row } = props;
  const first = row.cells.find((c) => c.kind === "item");
  if (row.group && "day" in row.group) {
    const words = dayWords(row.group.day, first?.kind === "item" ? first.item : undefined);
    return (
      <>
        <span className="page-rail-name">{words.name}</span>
        {words.date && <small className="muted">{words.date}</small>}
      </>
    );
  }
  if (row.group && "part" in row.group)
    return <span className="page-rail-name">{row.group.part}</span>;
  return <span className="page-rail-name">{row.id === "lead" ? "" : "No time"}</span>;
};

/** The page's rows, as laid out. */
export const Rows = () => {
  const { composed, doc } = usePageView();
  if (!composed.rows.length)
    return (
      <p className="muted page-nothing">
        {composed.total
          ? "No pictures match. Remove a filter, or clear the search."
          : doc.now.layout.flow === "written"
            ? "Nothing written yet. Add a section or text."
            : "No pictures on the page yet: sync some, or add text at a time."}
      </p>
    );
  return (
    <div className="page-rows" data-flat={composed.flat || undefined}>
      <p className="page-narrow muted">
        Shown as a phone shows it, one column. Widen the middle column to see the page's columns.
      </p>
      {composed.rows.map((row) =>
        row.kind === "section" ? (
          <section
            key={row.id}
            className="page-row page-row--section"
            aria-label={row.section.title ?? row.id}
          >
            <SectionHead row={row} />
            <div className="page-grid">
              {row.cells.map((c, _i, cells) => (
                <CellView
                  key={c.kind === "item" ? `i${c.item.id}` : c.block.id}
                  cell={c}
                  near={itemsOf(cells)}
                />
              ))}
            </div>
            <SectionFoot id={row.id} />
          </section>
        ) : (
          <section key={row.id} className="page-row" aria-label={row.id}>
            {!composed.flat && (
              <header className="page-rail">
                <RailName row={row} />
              </header>
            )}
            <div className="page-grid">
              {row.cells.map((c, _i, cells) => (
                <CellView
                  key={c.kind === "item" ? `i${c.item.id}` : c.block.id}
                  cell={c}
                  near={itemsOf(cells)}
                />
              ))}
            </div>
          </section>
        ),
      )}
    </div>
  );
};
