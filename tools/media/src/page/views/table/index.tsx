// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The table, for bulk work: one row per picture shown, with the columns chosen in their order.
 * A click on a row picks it, as a tile does, and puts the cursor on that cell. Enter or a double
 * click edits a cell; Enter keeps it and moves down, Tab keeps it and moves right, Escape leaves
 * it. ⌘D fills the cursor's column down from the first row picked to the others; a paste sets a
 * value on every row picked, or a block of cells from the cursor down. Every edit collects a
 * change; Review changes writes them all through the one review. The menu shows and orders
 * columns, and takes the rows out as CSV or YAML and back in as changes.
 *
 * @module
 */

import {
  type CellContext,
  type ColumnDef,
  columnOrderingFeature,
  columnVisibilityFeature,
  flexRender,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Change, Picture } from "../../api.ts";
import { SaveEdits, useCollect, useKept } from "../../changes/index.tsx";
import {
  type Applied,
  applied,
  isTagFact,
  type Origin,
  setChange,
  tagsIn,
  textOf,
  valueOf,
  valueWords,
} from "../../changes/model.ts";
import { type FilterContext } from "../../filters/attention.ts";
import { LOCATION_WORDS, SELECTION_WORDS, SYNC_WORDS } from "../../filters/states.ts";
import { type Marks, marksOf, syncWords, waitingWords } from "../../select/marks.ts";
import { SourceMark, SyncBadge, WaitingMarks } from "../../shared/marks.tsx";
import { pickOf, Thumb } from "../../shared/Tile.tsx";
import { useTip } from "../../shared/Tip.tsx";
import { useShell } from "../../shell/context.ts";
import { nameOf, useFilterContext, useShown } from "../../store/media.ts";
import { type Store, useStore } from "../../store/store.ts";
import { type Column, COLUMNS, HEADINGS, isEditable, useLayout } from "./columns.ts";
import { kindOf, readSheet, type SheetRow, toCsv, toYaml } from "./sheet.ts";
import "./table.css";

/** What the table does beyond showing rows: hide columns and order them. */
const FEATURES = tableFeatures({ columnVisibilityFeature, columnOrderingFeature });

/** A row: its picture, its values with the changes collected, the album open, and its marks. */
interface Row {
  readonly picture: Picture;
  readonly seen: Applied;
  readonly album: string | undefined;
  readonly marks: Marks;
}

/** A row's value of a fact, as the changes leave it. */
const valueIn = (row: Row, fact: string) =>
  fact in row.seen.values ? row.seen.values[fact] : valueOf(row.picture.facts, fact);

/** A cell's text: a fact's value, or what the column says of the picture. */
const cellText = (row: Row, column: Column): string => {
  if (column === "name") return nameOf(row.picture);
  if (column === "location") return LOCATION_WORDS[row.marks.location].name;
  if (column === "selection")
    return row.marks.selection ? SELECTION_WORDS[row.marks.selection].name : "";
  if (column === "sync")
    return row.marks.sync === "current" ? SYNC_WORDS.current.name : (syncWords(row.marks) ?? "");
  if (column === "marks") return waitingWords(row.marks).join(" · ");
  if (column === "thumb") return "";
  return textOf(valueIn(row, column));
};

/** A row's waiting marks, with what they say in a tip and for screen readers. */
const MarksCell = ({ row }: { readonly row: Row }) => {
  const words = cellText(row, "marks");
  const { props: tip, tip: shown } = useTip<HTMLSpanElement>(words || undefined);
  return (
    <>
      <span {...tip} className="cell-marks">
        <WaitingMarks marks={row.marks} />
        {words && <span className="vh">{words}</span>}
      </span>
      {shown}
    </>
  );
};

/** A tag as a chip: its last part, its whole path in a tip. */
const TagChip = ({ tag }: { readonly tag: string }) => {
  const { props: tip, tip: shown } = useTip<HTMLSpanElement>(
    tag.includes("|") ? tag.replaceAll("|", " › ") : undefined,
  );
  return (
    <>
      <span {...tip} className="cell-tag">
        {tag.slice(tag.lastIndexOf("|") + 1)}
      </span>
      {shown}
    </>
  );
};

/**
 * One cell: a thumbnail, what the next Sync does, the waiting marks, tags as chips, or a value, each fact with
 * the mark of where it came from.
 */
const TableCell = ({ row, column }: CellContext<typeof FEATURES, Row>) => {
  const r = row.original;
  const c = column.id as Column;
  if (c === "thumb") return <Thumb picture={r.picture} small />;
  if (c === "sync" && r.marks.sync !== undefined)
    return r.marks.sync === "current" ? (
      <span className="cell-quiet">{SYNC_WORDS.current.name}</span>
    ) : (
      <SyncBadge marks={r.marks} tip />
    );
  if (c === "marks") return <MarksCell row={r} />;
  const origin: Origin | undefined = r.seen.origins[c];
  const value = valueIn(r, c);
  return (
    <>
      {isTagFact(c) && Array.isArray(value) ? (
        <span className="cell-tags">
          {(value as readonly string[]).map((t) => (
            <TagChip key={t} tag={t} />
          ))}
        </span>
      ) : (
        <span className="cell-text">
          {c === "zone" ? valueWords(c, cellText(r, c)) : cellText(r, c)}
        </span>
      )}
      {origin && <SourceMark source={origin.source} reason={origin.reason} />}
    </>
  );
};

/** Every column, each drawn by {@link TableCell}. */
const DEFS: ColumnDef<typeof FEATURES, Row>[] = COLUMNS.map((c) => ({
  id: c,
  header: HEADINGS[c],
  cell: TableCell,
}));

/** The cursor: a row's picture id and a column. */
interface Cursor {
  readonly id: string;
  readonly column: Column;
}

/** The change setting a column's text on some pictures. */
const changeOf = (
  pictures: readonly Picture[],
  column: Column,
  text: string,
  changes: readonly Change[],
): Change | undefined =>
  setChange(pictures, column, isTagFact(column) ? tagsIn(text) : text.trim(), { changes });

/** What a sheet's cell holds to clear a fact: a blank one leaves it as it is. */
const CLEAR = "-";

/** Starts a download of some text as a file. */
const download = (name: string, type: string, text: string): void => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  // Safari starts the download after click() returns: the address must outlive it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

/** A cell being edited: its box, which keeps or leaves on Enter, Tab and Escape. */
const CellEditor = (props: {
  readonly text: string;
  readonly name: string;
  readonly onDone: (text: string | undefined, move?: "down" | "right") => void;
}) => {
  const [draft, setDraft] = useState(props.text);
  // Ended once: the box loses its focus as it goes, which mustn't keep what Escape left.
  const ended = useRef(false);
  const end = (text: string | undefined, move?: "down" | "right"): void => {
    if (ended.current) return;
    ended.current = true;
    props.onDone(text, move);
  };
  return (
    <input
      className="cell-edit"
      aria-label={props.name}
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- the cell was asked to be edited
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => end(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          end(draft, "down");
        } else if (e.key === "Tab") {
          e.preventDefault();
          end(draft, "right");
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          end(undefined);
        }
      }}
    />
  );
};

/** The menu: columns shown and their order, and the sheet out and in. */
const Menu = (props: {
  readonly layout: ReturnType<typeof useLayout>;
  readonly onExport: (kind: "csv" | "yaml") => void;
  readonly onImport: (e: ChangeEvent<HTMLInputElement>) => void;
}) => {
  const { layout, toggle, move, reset } = props.layout;
  return (
    <details className="table-menu">
      <summary>Columns and sheets</summary>
      <div className="table-menu-body">
        <ul aria-label="Columns">
          {layout.order.map((c, i) => (
            <li key={c}>
              <label>
                <input
                  type="checkbox"
                  checked={!layout.hidden.includes(c)}
                  disabled={c === "name"}
                  onChange={() => toggle(c)}
                />
                {HEADINGS[c]}
              </label>
              <button
                type="button"
                className="link"
                aria-label={`Move ${HEADINGS[c]} earlier`}
                disabled={i === 0}
                onClick={() => move(c, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                className="link"
                aria-label={`Move ${HEADINGS[c]} later`}
                disabled={i === layout.order.length - 1}
                onClick={() => move(c, 1)}
              >
                ↓
              </button>
            </li>
          ))}
        </ul>
        <div className="form-actions">
          <button type="button" className="btn btn--ghost btn--sm" onClick={reset}>
            Every column
          </button>
          <button type="button" className="btn btn--sm" onClick={() => props.onExport("csv")}>
            Export CSV
          </button>
          <button type="button" className="btn btn--sm" onClick={() => props.onExport("yaml")}>
            Export YAML
          </button>
          <label className="btn btn--sm">
            Import…
            <input
              type="file"
              className="vh"
              accept=".csv,.yaml,.yml"
              aria-label="Import a sheet"
              onChange={props.onImport}
            />
          </label>
        </div>
      </div>
    </details>
  );
};

/** Moves the cursor by rows and columns, within the table. */
const step = (
  cursor: Cursor,
  rows: readonly Row[],
  columns: readonly Column[],
  down: number,
  right: number,
): Cursor | undefined => {
  const r = rows.findIndex((x) => x.picture.id === cursor.id) + down;
  const c = columns.indexOf(cursor.column) + right;
  const row = rows[r];
  const column = columns[c];
  return row && column ? { id: row.picture.id, column } : undefined;
};

/** The rows picked, in the order shown. */
const pickedRows = (rows: readonly Row[], selected: ReadonlySet<string>): Row[] =>
  rows.filter((r) => selected.has(r.picture.id));

/** Picks a row and moves the cursor to it, as a click does. */
const pickRow = (store: Store, id: string, order: readonly string[]): void =>
  store.pick(id, "one", order);

export const TableView = () => {
  const shown = useShown();
  const [selected, store] = useStore((s) => s.selected);
  const [album] = useStore((s) => s.album);
  const context: FilterContext = useFilterContext();
  const [changes] = useStore((s) => s.changes);
  const { kept } = useKept();
  const collect = useCollect();
  const { tell } = useShell();
  const layout = useLayout();
  const [cursor, setCursor] = useState<Cursor>();
  const [editing, setEditing] = useState(false);
  const grid = useRef<HTMLTableElement>(null);
  const rows = useMemo(
    () =>
      shown.map((picture) => ({
        picture,
        seen: applied(picture, changes, kept),
        album,
        marks: marksOf(picture, context),
      })),
    [shown, changes, kept, album, context],
  );
  const order = useMemo(() => rows.map((r) => r.picture.id), [rows]);
  const columns = layout.shown;

  const table = useTable({
    features: FEATURES,
    data: rows,
    columns: DEFS,
    getRowId: (r) => r.picture.id,
    state: {
      columnOrder: [...layout.layout.order],
      columnVisibility: Object.fromEntries(layout.layout.hidden.map((c) => [c, false])),
    },
  });

  /** Sets a column's text on some rows, as one change. */
  const setOn = (targets: readonly Row[], column: Column, text: string): void =>
    collect(
      changeOf(
        targets.map((r) => r.picture),
        column,
        text,
        changes,
      ),
    );

  /** Ends editing a cell: keeps the text when given, and moves the cursor. */
  const done = (row: Row, column: Column, text: string | undefined, move?: "down" | "right") => {
    setEditing(false);
    if (text !== undefined && text !== cellText(row, column)) setOn([row], column, text);
    const next =
      move &&
      step(
        { id: row.picture.id, column },
        rows,
        columns,
        move === "down" ? 1 : 0,
        move === "right" ? 1 : 0,
      );
    if (next) {
      setCursor(next);
      if (move === "down") pickRow(store, next.id, order);
    }
    grid.current?.focus();
  };

  /** Fills the cursor's column down: the first picked row's value onto the other rows picked. */
  const fillDown = (): void => {
    const picked = pickedRows(rows, selected);
    const column = cursor?.column;
    const [first, ...rest] = picked;
    if (!first || !rest.length || !column || !isEditable(column)) {
      tell({ text: "Pick a cell to fill from, then the rows below it to fill." });
      return;
    }
    setOn(rest, column, cellText(first, column));
  };

  const keys = (e: KeyboardEvent<HTMLTableElement>): void => {
    if (editing || e.target !== grid.current) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      fillDown();
      return;
    }
    const moves: Record<string, [number, number]> = {
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
    };
    const by = moves[e.key];
    if (by) {
      e.preventDefault();
      const first = rows[0];
      const from = cursor ?? (first && { id: first.picture.id, column: columns[0] as Column });
      const next = from && (cursor ? step(from, rows, columns, ...by) : from);
      if (!next) return;
      setCursor(next);
      if (by[0]) store.pick(next.id, e.shiftKey ? "range" : "one", order);
    } else if (e.key === "Enter" && cursor && isEditable(cursor.column)) {
      e.preventDefault();
      setEditing(true);
    }
  };

  const paste = (e: ClipboardEvent<HTMLTableElement>): void => {
    if (editing || !cursor || e.target !== grid.current) return;
    e.preventDefault();
    const lines = e.clipboardData
      .getData("text/plain")
      .replace(/\r?\n$/, "")
      .split(/\r?\n/)
      .map((l) => l.split("\t"));
    const one = lines.length === 1 && lines[0]?.length === 1;
    if (one) {
      const picked = pickedRows(rows, selected);
      if (isEditable(cursor.column))
        setOn(
          picked.length ? picked : rows.filter((r) => r.picture.id === cursor.id),
          cursor.column,
          lines[0]?.[0] ?? "",
        );
      return;
    }
    const top = rows.findIndex((r) => r.picture.id === cursor.id);
    const left = columns.indexOf(cursor.column);
    lines.forEach((cells, i) => {
      const row = rows[top + i];
      if (!row) return;
      cells.forEach((text, j) => {
        const column = columns[left + j];
        if (column && isEditable(column)) setOn([row], column, text);
      });
    });
  };

  const exportAs = (kind: "csv" | "yaml"): void => {
    const cols = ["file", ...columns.filter((c) => c !== "thumb" && c !== "marks")];
    const sheet: SheetRow[] = rows.map((r) => ({
      file: r.picture.stack?.files[0]?.file ?? r.picture.cloud?.name ?? r.picture.id,
      ...Object.fromEntries(columns.map((c) => [c, cellText(r, c)])),
    }));
    const name = (album ?? "album").split("/").at(-1) as string;
    if (kind === "csv") download(`${name}.csv`, "text/csv;charset=utf-8", toCsv(cols, sheet));
    else download(`${name}.yaml`, "application/yaml", toYaml(cols, sheet));
  };

  const importSheet = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const kind = kindOf(file.name);
    try {
      if (!kind) throw new Error("a sheet is a .csv or .yaml file");
      const sheet = readSheet(await file.text(), kind);
      // The same value of a column on several pictures is one change.
      const groups = new Map<string, { column: Column; text: string; rows: Row[] }>();
      let unmatched = 0;
      for (const line of sheet) {
        const row = rows.find(
          (r) =>
            (line["file"] !== undefined &&
              (r.picture.stack?.files.some((f) => f.file === line["file"]) ||
                r.picture.cloud?.name === line["file"])) ||
            (line["name"] !== undefined && nameOf(r.picture) === line["name"]),
        );
        if (!row) {
          unmatched += 1;
          continue;
        }
        for (const [column, cell] of Object.entries(line)) {
          // A blank cell (or one a short row lacks) leaves the fact alone; a lone "-" clears it.
          if (!isEditable(column) || !cell.trim()) continue;
          const text = cell.trim() === CLEAR ? "" : cell;
          if (text === cellText(row, column as Column)) continue;
          const key = `${column}\u0000${text}`;
          const group = groups.get(key) ?? { column: column as Column, text, rows: [] };
          groups.set(key, { ...group, rows: [...group.rows, row] });
        }
      }
      for (const g of groups.values()) setOn(g.rows, g.column, g.text);
      tell({
        text: `${file.name}: ${groups.size} ${groups.size === 1 ? "change" : "changes"} collected${unmatched ? `; ${unmatched} ${unmatched === 1 ? "row matches" : "rows match"} no picture here` : ""}.`,
      });
    } catch (error) {
      tell({ text: `${file.name}: ${(error as Error).message}`, tone: "problem" });
    }
  };

  return (
    <div className="table-pane">
      <div className="table-bar">
        <Menu layout={layout} onExport={exportAs} onImport={(e) => void importSheet(e)} />
        <button type="button" className="btn btn--sm" aria-keyshortcuts="Meta+D" onClick={fillDown}>
          Fill down
        </button>
        <SaveEdits />
      </div>
      <div className="table-scroll">
        {/* The table takes the keys and pastes while no cell is being edited. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- its keys move the cursor and paste */}
        <table
          ref={grid}
          className="table-view"
          aria-label="Pictures as a table"
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the cursor moves through the table by keys
          tabIndex={0}
          onKeyDown={keys}
          onPaste={paste}
        >
          <thead>
            {table.getHeaderGroups().map((g) => (
              <tr key={g.id}>
                {g.headers.map((h) => (
                  <th key={h.id} scope="col" data-column={h.id}>
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                aria-selected={selected.has(row.id)}
                onClick={(e) => store.pick(row.id, pickOf(e), order)}
              >
                {row.getVisibleCells().map((cell) => {
                  const column = cell.column.id as Column;
                  const here = cursor?.id === row.id && cursor.column === column;
                  return (
                    <td
                      key={cell.id}
                      data-column={column}
                      data-cursor={here || undefined}
                      onClick={() => setCursor({ id: row.id, column })}
                      onDoubleClick={() => {
                        if (!isEditable(column)) return;
                        setCursor({ id: row.id, column });
                        setEditing(true);
                      }}
                    >
                      {here && editing ? (
                        <CellEditor
                          text={cellText(row.original, column)}
                          name={`${HEADINGS[column]} of ${nameOf(row.original.picture)}`}
                          onDone={(text, move) => done(row.original, column, text, move)}
                        />
                      ) : (
                        flexRender(cell.column.columnDef.cell, cell.getContext())
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
