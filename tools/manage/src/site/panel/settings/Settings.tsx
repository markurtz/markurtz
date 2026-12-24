// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Settings: site.yaml's labels and weights. Each list of labels opens to its values, each with the
 * pages that use it; a value is added, renamed or merged into another (every page and filter that
 * uses it changes with it), or taken out once no page uses it. Weights are grams in a cup by
 * ingredient, for recipes' metric switch. Screens other parts mark for Settings list after these,
 * one row each.
 *
 * @module
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  changeLabel,
  type LabelChange,
  type Labels,
  readLabels,
  readSettings,
  type SiteFile,
  writeSettings,
} from "../api.ts";
import { Icon } from "../icon.tsx";
import { settingsOf, type ToolProps } from "../registry.ts";
import { listName, pagesWords, renamedWords, SETTINGS_WORDS, valueControl } from "./words.ts";

/** The message of anything thrown. */
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** One value of a list: its words, its pages, Rename and Remove. */
const Value = ({
  list,
  value,
  words,
  pages,
  onChange,
}: {
  readonly list: string;
  readonly value: string;
  readonly words: string;
  readonly pages: readonly string[];
  readonly onChange: (list: string, change: LabelChange) => Promise<boolean>;
}) => {
  const [renaming, setRenaming] = useState(false);
  const [to, setTo] = useState(value);
  if (renaming)
    return (
      <li className="item">
        <form
          className="rename"
          onSubmit={(e) => {
            e.preventDefault();
            void onChange(list, { from: value, to }).then((ok) => ok && setRenaming(false));
          }}
        >
          <input
            type="text"
            aria-label={valueControl(SETTINGS_WORDS.rename, value)}
            value={to}
            // The box opens on a press of Rename, so it takes the focus at once.
            // oxlint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            onChange={(e) => setTo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                e.nativeEvent.stopImmediatePropagation();
                setRenaming(false);
              }
            }}
          />
          <button type="submit" className="primary" disabled={!to.trim() || to.trim() === value}>
            {SETTINGS_WORDS.save}
          </button>
          <button type="button" className="add quiet-button" onClick={() => setRenaming(false)}>
            {SETTINGS_WORDS.cancel}
          </button>
        </form>
      </li>
    );
  return (
    <li className="item">
      <span className="item-name">
        <span className="row-name">{words}</span>
        <span className="row-detail">
          {words === value ? "" : `${value} · `}
          {pagesWords(pages.length)}
        </span>
      </span>
      <span className="item-tools">
        <button
          type="button"
          className="tool small"
          aria-label={valueControl(SETTINGS_WORDS.rename, value)}
          title={SETTINGS_WORDS.rename}
          onClick={() => {
            setTo(value);
            setRenaming(true);
          }}
        >
          <Icon name="pen" />
        </button>
        <button
          type="button"
          className="tool small"
          aria-label={valueControl(SETTINGS_WORDS.remove, value)}
          title={pages.length ? SETTINGS_WORDS.inUse : SETTINGS_WORDS.remove}
          disabled={pages.length > 0}
          onClick={() => void onChange(list, { drop: value })}
        >
          <Icon name="x" />
        </button>
      </span>
    </li>
  );
};

/** Where the lists opened in Settings are kept, so the site's reload leaves them open. */
const OPEN_KEY = "manage:open-lists";

/** The lists open in Settings, as kept. */
export const openLists = (): string[] => {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(OPEN_KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((l): l is string => typeof l === "string") : [];
  } catch {
    return [];
  }
};

/** Keeps a list open or closed across the site's reload. */
export const keepOpenList = (list: string, open: boolean): void => {
  const others = openLists().filter((l) => l !== list);
  sessionStorage.setItem(OPEN_KEY, JSON.stringify(open ? [...others, list] : others));
};

/** One list of labels, opened by its heading's button; it stays open across the site's reload. */
const List = ({
  list,
  values,
  onChange,
}: Labels["lists"][number] & {
  readonly onChange: (list: string, change: LabelChange) => Promise<boolean>;
}) => {
  const [open, setOpen] = useState(() => openLists().includes(list));
  const [adding, setAdding] = useState("");
  const id = useId();
  return (
    <li className="setting-list">
      <h4 className="sub-title">
        <button
          type="button"
          className="disclosure"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            keepOpenList(list, !open);
            setOpen(!open);
          }}
        >
          <Icon name="chevron-down" flip={open} />
          {listName(list)}
          <span className="row-detail"> {values.length}</span>
        </button>
      </h4>
      <div id={id} hidden={!open}>
        <ul className="items">
          {values.map((v) => (
            <Value key={v.value} list={list} {...v} onChange={onChange} />
          ))}
        </ul>
        <form
          className="item"
          onSubmit={(e) => {
            e.preventDefault();
            void onChange(list, { add: adding }).then((ok) => ok && setAdding(""));
          }}
        >
          <input
            type="text"
            aria-label={`${SETTINGS_WORDS.newLabel}, ${listName(list)}`}
            placeholder={SETTINGS_WORDS.newLabel}
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
          />
          <button type="submit" className="add" disabled={!adding.trim()}>
            <Icon name="plus" /> {SETTINGS_WORDS.add}
          </button>
        </form>
      </div>
    </li>
  );
};

/** Grams in a cup, by ingredient, with one to add. */
const Weights = ({
  settings,
  onWrite,
}: {
  readonly settings: SiteFile;
  readonly onWrite: (name: string, grams: number | undefined) => Promise<boolean>;
}) => {
  const weights = (settings.raw as { weights?: Record<string, number> } | null)?.weights ?? {};
  const [name, setName] = useState("");
  const [grams, setGrams] = useState("");
  const [problem, setProblem] = useState<string>();
  const table = useRef<HTMLTableElement>(null);
  return (
    <section aria-labelledby="settings-weights">
      <h3 id="settings-weights" className="sub-title">
        {SETTINGS_WORDS.weights}
      </h3>
      <p className="field-help">{SETTINGS_WORDS.weightsHelp}</p>
      <table className="weights" ref={table}>
        <thead>
          <tr>
            <th scope="col">{SETTINGS_WORDS.ingredient}</th>
            <th scope="col">{SETTINGS_WORDS.grams}</th>
            <th scope="col">
              <span className="vh">{SETTINGS_WORDS.remove}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(weights).map(([ingredient, g]) => (
            <tr key={ingredient}>
              <th scope="row" tabIndex={-1} data-ingredient={ingredient}>
                {ingredient}
              </th>
              <td>{g}</td>
              <td>
                <button
                  type="button"
                  className="tool small"
                  aria-label={valueControl(SETTINGS_WORDS.remove, ingredient)}
                  title={SETTINGS_WORDS.remove}
                  onClick={() => void onWrite(ingredient, undefined)}
                >
                  <Icon name="x" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form
        className="item weigh"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(grams);
          if (!name.trim()) return setProblem(SETTINGS_WORDS.nameNeeded);
          if (!grams.trim() || !Number.isFinite(n) || n <= 0)
            return setProblem(SETTINGS_WORDS.gramsNeeded);
          // One already listed is never written over: its row takes the focus.
          const named = name.trim().toLowerCase();
          if (Object.hasOwn(weights, named)) {
            [...(table.current?.querySelectorAll<HTMLElement>("[data-ingredient]") ?? [])]
              .find((th) => th.dataset["ingredient"] === named)
              ?.focus();
            return setProblem(SETTINGS_WORDS.weightThere(named, weights[named] as number));
          }
          setProblem(undefined);
          void onWrite(named, n).then((ok) => {
            if (ok) {
              setName("");
              setGrams("");
            }
            return undefined;
          });
          return undefined;
        }}
      >
        <input
          type="text"
          aria-label={SETTINGS_WORDS.newIngredient}
          placeholder={SETTINGS_WORDS.newIngredient}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          type="text"
          inputMode="decimal"
          aria-label={SETTINGS_WORDS.grams}
          placeholder={SETTINGS_WORDS.grams}
          value={grams}
          onChange={(e) => setGrams(e.target.value)}
        />
        <button type="submit" className="add">
          <Icon name="plus" /> {SETTINGS_WORDS.add}
        </button>
      </form>
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  );
};

/** The Settings screen. */
export const Settings = ({ changed, go }: Pick<ToolProps, "changed" | "go">) => {
  const [labels, setLabels] = useState<Labels>();
  const [settings, setSettings] = useState<SiteFile>();
  const [said, setSaid] = useState<{ text: string; failed: boolean }>();
  const reload = useCallback(async (): Promise<void> => {
    const [l, s] = await Promise.all([readLabels(), readSettings()]);
    setLabels(l);
    setSettings(s);
  }, []);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [l, s] = await Promise.all([readLabels(), readSettings()]);
        if (!live) return;
        setLabels(l);
        setSettings(s);
      } catch (e) {
        if (live) setSaid({ text: messageOf(e), failed: true });
      }
    })();
    return () => {
      live = false;
    };
    // Read again for each write or change heard, which `changed` counts.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- as above
  }, [changed]);

  // The lists and weights are drawn only once both are read, so the handlers have them.
  const onLabel = async (list: string, change: LabelChange): Promise<boolean> => {
    const now = labels as Labels;
    const merged =
      "from" in change &&
      now.lists.find((l) => l.list === list)?.values.some((v) => v.value === change.to.trim());
    const wrote = await changeLabel(now.stamp, list, change);
    if (wrote.ok) {
      setSaid({
        text:
          "from" in change
            ? renamedWords(change.from, change.to.trim(), Boolean(merged), wrote.file.changed)
            : SETTINGS_WORDS.save,
        failed: false,
      });
      await reload();
      return true;
    }
    setSaid({ text: wrote.clash ? SETTINGS_WORDS.clash : wrote.message, failed: true });
    if (wrote.clash) await reload();
    return false;
  };

  const onWeight = async (name: string, grams: number | undefined): Promise<boolean> => {
    const wrote = await writeSettings((settings as SiteFile).stamp, [
      { path: ["weights", name], value: grams },
    ]);
    if (wrote.ok) {
      setSettings(wrote.file);
      setSaid(undefined);
      await reload();
      return true;
    }
    setSaid({ text: wrote.clash ? SETTINGS_WORDS.clash : wrote.message, failed: true });
    if (wrote.clash) await reload();
    return false;
  };

  const more = settingsOf();
  if (!labels || !settings) return <p className="quiet">{said?.text ?? SETTINGS_WORDS.loading}</p>;
  return (
    <div className="fields settings">
      <section aria-labelledby="settings-labels">
        <h3 id="settings-labels" className="sub-title">
          {SETTINGS_WORDS.labels}
        </h3>
        <p className="field-help">{SETTINGS_WORDS.labelsHelp}</p>
        <ul className="setting-lists">
          {labels.lists.map((l) => (
            <List key={l.list} {...l} onChange={onLabel} />
          ))}
        </ul>
      </section>
      <Weights settings={settings} onWrite={onWeight} />
      {more.length > 0 ? (
        <ul className="rows" aria-label={SETTINGS_WORDS.more}>
          {more.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                className="row"
                onClick={() => go({ name: "tool", tool: t.id })}
              >
                <span className="row-name">{t.name}</span>
                <Icon name="arrow-right" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <output className="status" data-status={said?.failed ? "failed" : "saved"}>
        {said?.text}
      </output>
    </div>
  );
};
