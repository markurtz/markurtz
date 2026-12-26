// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Settings: one page in three sections, with a short index at the top. Pictures first: the
 * screens other parts mark for Settings (location history, faces, tags, where writes go,
 * storage), one row each. Then Site labels: each list of site.yaml's labels opens to its values,
 * each with the pages that use it; a value is added, renamed or merged into another (every page
 * and filter that uses it changes with it), or taken out once no page uses it. Then Recipes:
 * grams in a cup by ingredient, for recipes' metric switch.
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
import { Icon } from "../kit/icons.tsx";
import { settingsOf, type ToolProps } from "../registry.ts";
import { WORDS } from "../words.ts";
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
  // Rename's box put away, the focus goes back to the Rename button, not to the page.
  const back = useRef(false);
  const stop = (): void => {
    back.current = true;
    setRenaming(false);
  };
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
                stop();
              }
            }}
          />
          <button type="submit" className="primary" disabled={!to.trim() || to.trim() === value}>
            {SETTINGS_WORDS.save}
          </button>
          <button type="button" className="add quiet-button" onClick={stop}>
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
          ref={(button) => {
            if (!button || !back.current) return;
            back.current = false;
            button.focus({ preventScroll: true });
          }}
          onClick={() => {
            setTo(value);
            setRenaming(true);
          }}
        >
          <Icon name="edit" />
        </button>
        <button
          type="button"
          className="tool small"
          aria-label={valueControl(SETTINGS_WORDS.remove, value)}
          title={pages.length ? SETTINGS_WORDS.inUse : SETTINGS_WORDS.remove}
          disabled={pages.length > 0}
          onClick={() => void onChange(list, { drop: value })}
        >
          <Icon name="close" />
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
  field,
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
          <Icon name="down" flip={open} />
          {listName(list, field)}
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
            aria-label={`${SETTINGS_WORDS.newLabel}, ${listName(list, field)}`}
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
  const gramsBox = useRef<HTMLInputElement>(null);
  const weights = (settings.raw as { weights?: Record<string, number> } | null)?.weights ?? {};
  const [name, setName] = useState("");
  const [grams, setGrams] = useState("");
  const [problem, setProblem] = useState<string>();
  const table = useRef<HTMLTableElement>(null);
  return (
    <div>
      <h4 id="settings-weights" className="sub-title">
        {SETTINGS_WORDS.weights}
      </h4>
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
                  <Icon name="close" />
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
          // A comma is the decimal mark ("200,5"). One before exactly three digits, or beside a
          // point, reads as a thousands mark ("1,200"), which would save 1.2: it is asked again.
          const typed = grams.trim();
          const thousands = /,\d{3}$/.test(typed) || (typed.includes(",") && typed.includes("."));
          const n = thousands ? NaN : Number(typed.replace(",", "."));
          const ingredient = name.trim().toLowerCase();
          if (!ingredient) return setProblem(SETTINGS_WORDS.nameNeeded);
          // One already listed is never written over: its row takes the focus.
          if (Object.hasOwn(weights, ingredient)) {
            [...(table.current?.querySelectorAll<HTMLElement>("[data-ingredient]") ?? [])]
              .find((th) => th.dataset["ingredient"] === ingredient)
              ?.focus();
            return setProblem(
              SETTINGS_WORDS.weightThere(ingredient, weights[ingredient] as number),
            );
          }
          if (!grams.trim() || !Number.isFinite(n) || n <= 0) {
            gramsBox.current?.focus();
            return setProblem(SETTINGS_WORDS.gramsNeeded);
          }
          setProblem(undefined);
          void onWrite(ingredient, n).then((ok) => {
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
          ref={gramsBox}
          type="text"
          inputMode="decimal"
          aria-label={SETTINGS_WORDS.grams}
          placeholder={SETTINGS_WORDS.gramsShort}
          aria-invalid={problem === SETTINGS_WORDS.gramsNeeded || undefined}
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
    </div>
  );
};

/** A section's heading, which the index at the top moves to. */
const Head = ({ id, text }: { readonly id: string; readonly text: string }) => (
  <h3 id={id} className="sub-title" tabIndex={-1}>
    {text}
  </h3>
);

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
            : WORDS.saved,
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
      // The write gave the file as it now is: nothing to read again.
      setSettings(wrote.file);
      setSaid(undefined);
      return true;
    }
    setSaid({ text: wrote.clash ? SETTINGS_WORDS.clash : wrote.message, failed: true });
    if (wrote.clash) await reload();
    return false;
  };

  const more = settingsOf();
  if (!labels || !settings) return <p className="quiet">{said?.text ?? SETTINGS_WORDS.loading}</p>;
  const sections = [
    { id: "settings-pictures", text: SETTINGS_WORDS.pictures },
    { id: "settings-labels", text: SETTINGS_WORDS.labels },
    { id: "settings-recipes", text: SETTINGS_WORDS.recipes },
  ].filter((t) => t.id !== "settings-pictures" || more.length > 0);
  return (
    <div className="fields settings">
      <nav aria-label={SETTINGS_WORDS.index}>
        <ul className="settings-index">
          {sections.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                className="add quiet-button"
                onClick={(e) => {
                  // The panel draws in a shadow root: its heading is found there.
                  const root = e.currentTarget.getRootNode() as ShadowRoot | Document;
                  const head = root.getElementById(t.id);
                  head?.scrollIntoView?.({ block: "start" });
                  head?.focus({ preventScroll: true });
                }}
              >
                {t.text}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {more.length > 0 ? (
        <section aria-labelledby="settings-pictures">
          <Head id="settings-pictures" text={SETTINGS_WORDS.pictures} />
          <ul className="rows">
            {more.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  className="row"
                  onClick={() => go({ name: "tool", tool: t.id })}
                >
                  <span className="row-name">{t.name}</span>
                  <Icon name="right" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-labelledby="settings-labels">
        <Head id="settings-labels" text={SETTINGS_WORDS.labels} />
        <p className="field-help">{SETTINGS_WORDS.labelsHelp}</p>
        <ul className="setting-lists">
          {labels.lists.map((l) => (
            <List key={l.list} {...l} onChange={onLabel} />
          ))}
        </ul>
      </section>
      <section aria-labelledby="settings-recipes">
        <Head id="settings-recipes" text={SETTINGS_WORDS.recipes} />
        <Weights settings={settings} onWrite={onWeight} />
      </section>
      <output className="status" data-status={said?.failed ? "failed" : "saved"}>
        {said?.text}
      </output>
    </div>
  );
};
