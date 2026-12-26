// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The recipe's or the guide's Cooklang, typed in the panel: colored as it is typed (ingredients,
 * cookware, timers, notes, the facts at the top), written after each pause so the page beside it
 * redraws. Under it, each ingredient measured in cups that the metric switch can't weigh, with
 * Add weight; and Import, which turns a recipe pasted from notes or a web page into Cooklang.
 *
 * @module
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../kit/icons.tsx";
import {
  type CookFile,
  readCook,
  readSettings,
  type SiteFile,
  writeCook,
  writeSettings,
} from "../api.ts";
import type { EditorProps } from "../registry.ts";
import { TypingContext, useTyped } from "../fields/typed.tsx";
import { importRecipe, keepFacts, tokens, unweighed, weightKey } from "./cooklang.ts";
import { COOK_WORDS } from "./words.ts";

/** The text, colored by part, behind the textarea that holds it (and on the recipe's card). */
export const Colors = ({ text }: { readonly text: string }) => (
  <pre className="cook-colors" aria-hidden="true">
    {tokens(text).map((t, n) =>
      t.part === "plain" ? (
        t.text
      ) : (
        // The parts have no key of their own; their place in the text is what they are.
        // oxlint-disable-next-line react/no-array-index-key
        <span key={n} className={`cook-${t.part}`}>
          {t.text}
        </span>
      ),
    )}
    {/* A last newline in a textarea makes a line of its own: so does this. */}
    {"\n"}
  </pre>
);

/** The Cooklang typed in, colored. */
const CookText = ({
  file,
  commit,
  label,
}: {
  readonly file: CookFile;
  readonly commit: (text: string) => void;
  readonly label: string;
}) => {
  const typed = useTyped("cook", file.text, commit);
  const back = useRef<HTMLDivElement>(null);
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="cook-edit" ref={back}>
        <Colors text={typed.value} />
        <textarea
          id={id}
          spellCheck={false}
          aria-describedby={`${id}-help`}
          {...typed}
          onScroll={(e) => {
            const pre = back.current?.firstElementChild;
            if (pre instanceof HTMLElement) {
              pre.scrollTop = e.currentTarget.scrollTop;
              pre.scrollLeft = e.currentTarget.scrollLeft;
            }
          }}
        />
      </div>
      <p className="field-help" id={`${id}-help`}>
        {COOK_WORDS.help}
      </p>
    </div>
  );
};

/** The ingredients the metric switch can't weigh, each with its grams in a cup to add. */
const Weights = ({
  text,
  settings,
  onSettings,
}: {
  readonly text: string;
  readonly settings: SiteFile;
  readonly onSettings: (next: SiteFile) => void;
}) => {
  const shared = useMemo(
    () => (settings.raw as { weights?: Record<string, number> } | null)?.weights ?? {},
    [settings],
  );
  const missing = unweighed(text, shared);
  const [grams, setGrams] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string>();
  if (missing.length === 0) return null;
  const add = async (name: string): Promise<void> => {
    const n = Number(grams[name]);
    if (!Number.isFinite(n) || n <= 0) return setProblem(COOK_WORDS.gramsNeeded);
    const wrote = await writeSettings(settings.stamp, [
      { path: ["weights", weightKey(name)], value: n },
    ]);
    if (wrote.ok) {
      setProblem(undefined);
      onSettings(wrote.file);
    } else {
      if (wrote.file) onSettings(wrote.file);
      setProblem(wrote.message);
    }
    return undefined;
  };
  return (
    <section className="cook-weights" aria-labelledby="cook-weights">
      <h3 id="cook-weights" className="sub-title">
        {COOK_WORDS.unweighed}
      </h3>
      <p className="field-help">{COOK_WORDS.unweighedHelp}</p>
      <ul className="items">
        {missing.map((i) => (
          <li key={i.name} className="item weigh">
            <span className="item-name">
              <span className="row-name">{i.name}</span>
              <span className="row-detail">{`${i.amount} ${i.unit}`}</span>
            </span>
            <input
              type="text"
              inputMode="decimal"
              aria-label={COOK_WORDS.gramsOf(i.name)}
              placeholder={COOK_WORDS.grams}
              value={grams[i.name] ?? ""}
              onChange={(e) => setGrams((g) => ({ ...g, [i.name]: e.target.value }))}
            />
            <button type="button" className="add" onClick={() => void add(i.name)}>
              <Icon name="plus" /> {COOK_WORDS.addWeight}
            </button>
          </li>
        ))}
      </ul>
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  );
};

/** Import: a recipe pasted from notes or a web page, turned into Cooklang to tidy. */
const Import = ({
  replacing,
  onUse,
}: {
  readonly replacing: boolean;
  readonly onUse: (text: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const id = useId();
  const made = useMemo(() => (pasted.trim() ? importRecipe(pasted) : ""), [pasted]);
  if (!open)
    return (
      <button type="button" className="add" onClick={() => setOpen(true)}>
        <Icon name="download" /> {COOK_WORDS.import}
      </button>
    );
  return (
    <section className="cook-import" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="sub-title">
        {COOK_WORDS.import}
      </h3>
      <div className="field">
        <label htmlFor={id}>{COOK_WORDS.paste}</label>
        <textarea
          id={id}
          rows={6}
          aria-describedby={`${id}-help`}
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
        />
        <p className="field-help" id={`${id}-help`}>
          {COOK_WORDS.pasteHelp}
        </p>
      </div>
      {made ? (
        <>
          <p className="sub-title">{COOK_WORDS.preview}</p>
          <div className="cook-edit read">
            <Colors text={made} />
          </div>
        </>
      ) : null}
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={!made}
          onClick={() => {
            onUse(made);
            setPasted("");
            setOpen(false);
          }}
        >
          {replacing ? COOK_WORDS.replace : COOK_WORDS.use}
        </button>
        <button type="button" className="add quiet-button" onClick={() => setOpen(false)}>
          {COOK_WORDS.cancel}
        </button>
      </div>
    </section>
  );
};

/** The Cooklang row's editor. */
export const Cook = ({ page, typing, onTyping }: EditorProps) => {
  const [file, setFile] = useState<CookFile>();
  const [settings, setSettings] = useState<SiteFile>();
  const [problem, setProblem] = useState<string>();
  const latest = useRef<CookFile>(undefined);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [cook, site] = await Promise.all([readCook(page.address), readSettings()]);
        if (!live) return;
        latest.current = cook;
        setFile(cook);
        setSettings(site);
      } catch (e) {
        if (live) setProblem(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [page.address]);

  // Writes go one after another, each over the version the last one left.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const commit = useCallback(
    (text: string): void => {
      queue.current = queue.current.then(async (): Promise<void> => {
        const now = latest.current;
        if (!now || now.text === text) return undefined;
        const wrote = await writeCook(page.address, now.stamp, text);
        if (wrote.ok) {
          latest.current = wrote.file;
          setProblem(undefined);
          setFile(wrote.file);
        } else {
          if (wrote.file) {
            latest.current = wrote.file;
            setFile(wrote.file);
          }
          setProblem(wrote.clash ? COOK_WORDS.clash : wrote.message);
        }
        return undefined;
      });
    },
    [page.address],
  );

  const typingState = useMemo(() => ({ typing, onTyping }), [typing, onTyping]);
  if (!file || !settings) return <p className="quiet">{problem ?? COOK_WORDS.loading}</p>;
  return (
    <TypingContext.Provider value={typingState}>
      <div className="fields">
        <CookText
          key={file.file}
          file={file}
          commit={commit}
          label={file.which === "guide" ? COOK_WORDS.guide : COOK_WORDS.recipe}
        />
        {problem ? (
          <p className="field-error" role="alert">
            {problem}
          </p>
        ) : null}
        {file.which === "recipe" ? (
          <>
            <Weights text={file.text} settings={settings} onSettings={setSettings} />
            <Import
              replacing={file.text.trim() !== ""}
              onUse={(text) => commit(keepFacts(file.text, text))}
            />
          </>
        ) : null}
      </div>
    </TypingContext.Provider>
  );
};
