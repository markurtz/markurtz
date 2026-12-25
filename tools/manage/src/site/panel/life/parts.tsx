// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An entry's life in the panel. Under Details: its Draft switch, what uses it, and Duplicate,
 * Rename and Delete, each opened in place (the panel never goes deeper than two steps). Above the
 * page's list: its Draft mark and + New for each kind its list holds. Search offers to make a new
 * page from the words typed, and each body row can be copied after itself.
 *
 * Rename and Delete show their plan first: every page that changes with it, and how. The step that
 * changes files is a button of its own, never what Enter in a field does.
 *
 * @module
 */

import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { formOf, listedKinds } from "@markurtz/content/rows";
import type { PageView } from "../api.ts";
import type { EditorProps, SearchProps, ToolProps } from "../registry.ts";
import { Tip } from "../kit/parts.tsx";
import { bodyOf, kindOfPage } from "../structure/PageRows.tsx";
import {
  type Answer,
  copyEntry,
  copyRow,
  type DeletePlan,
  goTo,
  goingTo,
  notGoing,
  type Life,
  type PlannedChange,
  planDelete,
  planRename,
  readLife,
  remove,
  rename,
  type RenamePlan,
} from "./api.ts";
import { LIFE, ONE, pictureUseWords, usedWords } from "./words.ts";
import { keepPlace } from "../state.ts";
import { entryRow } from "../structure/EntryList.tsx";

/** Where + New keeps the title Search was given, for the New screen to start with. */
export const NEW_TITLE_KEY = "manage:new-title";

/** The id of + New's screen for a kind. */
export const newScreen = (kind: string): string => `new-${kind}`;

/** The head menu's New: every kind of page New makes. */
export const NEW_MENU = "new";

/** A page's life, read again whenever its file is (its stamp changes). */
export const useLife = (address: string, stamp: string | undefined): Life | undefined => {
  const [life, setLife] = useState<Life>();
  useEffect(() => {
    let live = true;
    // A read that fails (the tool gone, the page moved) leaves the page with no life to show, as
    // one the server refuses does.
    const load = async (): Promise<void> => {
      // Offline, the page's life is unknown: the parts that use it stay hidden.
      const got = await readLife(address, stamp).catch(() => undefined);
      if (live) setLife(got?.ok ? got.value : undefined);
    };
    void load();
    return () => {
      live = false;
    };
  }, [address, stamp]);
  return life;
};

/** The list of what a plan changes on other pages. */
const Changes = ({
  changes,
  none,
}: {
  readonly changes: readonly PlannedChange[];
  readonly none: string;
}) =>
  changes.length === 0 ? (
    <p className="quiet">{none}</p>
  ) : (
    <ul className="life-list" aria-label={LIFE.changes}>
      {changes.map((c) => (
        <li key={c.id}>
          <span className="life-page">{c.title}</span>
          <span className="life-detail">
            {usedWords(c)}: {c.change}
          </span>
        </li>
      ))}
    </ul>
  );

/** One of an entry's steps: a button that opens its part below the row of steps, or closes it. */
const Step = ({
  name,
  open,
  controls,
  onToggle,
  why,
}: {
  readonly name: string;
  readonly open: boolean;
  readonly controls: string;
  readonly onToggle: () => void;
  /** Why it can't be taken: the button is off, with this as its hint. */
  readonly why?: string | undefined;
}) => (
  <button
    type="button"
    className="life-toggle"
    aria-expanded={why ? undefined : open}
    {...(open && !why ? { "aria-controls": controls } : {})}
    {...(why ? { disabled: true, title: why, "aria-description": why } : {})}
    onClick={onToggle}
  >
    {name}
  </button>
);

/** The part a step opens, brought into view as it opens. */
const Opened = ({
  id,
  children,
  onClose,
}: {
  readonly id: string;
  readonly children: ReactNode;
  /** Escape in it closes it, and only it: the panel stays on its screen. */
  readonly onClose: () => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // scrollIntoView answers a Promise in some browsers: an effect must give nothing back.
    ref.current?.scrollIntoView({ block: "nearest" });
  }, []);
  useEffect(() => {
    // The part is drawn before its effects run: its element is there.
    const el = ref.current as HTMLDivElement;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      // The step it came from takes the focus back once it is shut.
      const step = (el.getRootNode() as ParentNode).querySelector<HTMLElement>(
        `[aria-controls="${id}"]`,
      );
      onClose();
      requestAnimationFrame(() => step?.focus({ preventScroll: true }));
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [id, onClose]);
  return (
    <div className="life-open" id={id} ref={ref}>
      {children}
    </div>
  );
};

/**
 * A plan, shown once it is read: brought into view and given focus, so the step that carries it
 * out is the next thing a keyboard reaches.
 */
const Plan = ({ children }: { readonly children: ReactNode }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="life-plan" ref={ref} tabIndex={-1}>
      {children}
    </div>
  );
};

/** What a call said when it failed, for a line under the part. */
const failure = (answer: Answer<unknown>): string =>
  `${LIFE.failed}: ${answer.ok ? "" : answer.message}`;

/** A line saying why a step failed, read out as it shows and brought into view. */
const Problem = ({ text }: { readonly text: string | undefined }) =>
  text ? <ProblemLine key={text} text={text} /> : null;

const ProblemLine = ({ text }: { readonly text: string }) => {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <p className="life-problem" role="alert" ref={ref}>
      {text}
    </p>
  );
};

/**
 * Goes to an entry just made: its own page, open on a screen of it when one is named, or, for one
 * shown only as a card, its list with the panel open on the entry's screen.
 */
export const openMade = (
  made: { readonly address: string; readonly folder: string; readonly shows: string },
  row?: string,
): void => {
  if (made.shows !== made.address)
    keepPlace({ address: made.shows, screen: { name: "row", row: entryRow(made.folder) } });
  else if (row !== undefined) keepPlace({ address: made.shows, screen: { name: "row", row } });
  goTo(made.shows);
};

/** Duplicate: a new title for a draft copy. */
const Duplicate = ({ address, title }: { readonly address: string; readonly title: string }) => {
  const id = useId();
  const [name, setName] = useState(title);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    box.current?.select();
  }, []);
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    const got = await copyEntry(address, name);
    setBusy(false);
    if (!got.ok) return setProblem(failure(got));
    if (!got.value.ok) return setProblem(Object.values(got.value.problems).join("; "));
    openMade(got.value);
    return undefined;
  };
  return (
    <form className="life-form" onSubmit={(e) => void submit(e)}>
      <p className="field-help">{LIFE.duplicateHelp}</p>
      <div className="field">
        <label htmlFor={id}>{LIFE.duplicateTitle}</label>
        <input
          id={id}
          ref={box}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <Problem text={problem} />
      <button type="submit" className="life-go" disabled={busy}>
        {busy ? LIFE.working : LIFE.duplicateGo}
      </button>
    </form>
  );
};

/** Rename: a new slug, its plan, then the step that moves it. */
const Rename = ({ life }: { readonly life: Life }) => {
  const id = useId();
  const [slug, setSlug] = useState(life.slug ?? "");
  const [plan, setPlan] = useState<RenamePlan>();
  const [note, setNote] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const checkButton = useRef<HTMLButtonElement>(null);
  const check = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    // Each try's answer replaces the last one's: nothing of it stays while this one is asked.
    setNote(undefined);
    setProblem(undefined);
    setPlan(undefined);
    const got = await planRename(life.address, slug.trim());
    setPlan(got.ok ? got.value : undefined);
    setProblem(got.ok ? undefined : failure(got));
  };
  const go = async ({ stamp, shows }: RenamePlan): Promise<void> => {
    setBusy(true);
    goingTo(shows);
    const got = await rename(life.address, slug.trim(), stamp);
    setBusy(false);
    if (got.ok) return goTo(got.value.shows);
    notGoing();
    const now = (got.body as { plan?: RenamePlan } | undefined)?.plan;
    if (got.status === 409 && now) {
      setPlan(now);
      setNote(LIFE.changed);
    } else setProblem(failure(got));
    return undefined;
  };
  return (
    <form className="life-form" onSubmit={(e) => void check(e)}>
      <p className="field-help">{LIFE.renameHelp}</p>
      <div className="field">
        <label htmlFor={id}>{LIFE.slug}</label>
        <input
          id={id}
          type="text"
          spellCheck={false}
          autoCapitalize="none"
          value={slug}
          onChange={(e) => {
            setSlug(e.target.value);
            setPlan(undefined);
          }}
        />
      </div>
      <button type="submit" className="life-step" ref={checkButton}>
        {LIFE.renameCheck}
      </button>
      <Problem text={problem} />
      {plan ? (
        <Plan key={plan.stamp}>
          <p>
            <span className="life-page">{LIFE.renameTo}</span>{" "}
            <span className="life-address">{plan.to}</span>
          </p>
          {note ? <p className="life-problem">{note}</p> : null}
          <Changes changes={plan.changes} none={LIFE.renameNone} />
          <div className="life-actions">
            <button type="button" className="life-go" disabled={busy} onClick={() => void go(plan)}>
              {busy ? LIFE.working : LIFE.renameGo(plan.slug)}
            </button>
            <button
              type="button"
              className="life-toggle"
              onClick={() => {
                setPlan(undefined);
                requestAnimationFrame(() => checkButton.current?.focus());
              }}
            >
              {LIFE.cancel}
            </button>
          </div>
        </Plan>
      ) : null}
    </form>
  );
};

/** Delete: what goes, then the step that takes it away. */
const Delete = ({ life, title }: { readonly life: Life; readonly title: string }) => {
  const [plan, setPlan] = useState<DeletePlan>();
  const [note, setNote] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const check = useRef<HTMLButtonElement>(null);
  const see = async (): Promise<void> => {
    const got = await planDelete(life.address);
    setPlan(got.ok ? got.value : undefined);
    setProblem(got.ok ? undefined : failure(got));
  };
  const go = async ({ stamp, next }: DeletePlan): Promise<void> => {
    setBusy(true);
    goingTo(next);
    const got = await remove(life.address, stamp);
    setBusy(false);
    // The panel opens on the list it was in, not on the screen of an entry that is gone.
    if (got.ok) {
      keepPlace({ address: got.value.next, screen: { name: "page" } });
      return goTo(got.value.next);
    }
    notGoing();
    const now = (got.body as { plan?: DeletePlan } | undefined)?.plan;
    if (got.status === 409 && now) {
      setPlan(now);
      setNote(LIFE.changed);
    } else setProblem(failure(got));
    return undefined;
  };
  return (
    <div className="life-form">
      <p className="field-help">{LIFE.deleteHelp}</p>
      {plan ? null : (
        <button type="button" className="life-step" ref={check} onClick={() => void see()}>
          {LIFE.deleteCheck}
        </button>
      )}
      <Problem text={problem} />
      {plan ? (
        <Plan key={plan.stamp}>
          <p>
            <span className="life-page">{LIFE.deleteFiles}</span>{" "}
            <span className="life-address">{plan.files.join(", ")}</span>
          </p>
          {plan.hosted > 0 ? <p className="quiet">{LIFE.deleteHosted(plan.hosted)}</p> : null}
          {note ? <p className="life-problem">{note}</p> : null}
          <Changes changes={plan.changes} none={LIFE.deleteNone} />
          <div className="life-actions">
            <button
              type="button"
              className="life-go life-danger"
              disabled={busy}
              onClick={() => void go(plan)}
            >
              {busy ? LIFE.working : LIFE.deleteGo(title)}
            </button>
            <button
              type="button"
              className="life-toggle"
              onClick={() => {
                setPlan(undefined);
                // Its See what goes comes back: focus goes there, never to the page.
                requestAnimationFrame(() => check.current?.focus());
              }}
            >
              {LIFE.cancel}
            </button>
          </div>
        </Plan>
      ) : null}
    </div>
  );
};

/** What uses a page: each page that names it, a link the site goes to. */
const UsedBy = ({ life }: { readonly life: Life }) => (
  <section className="life-part" aria-label={LIFE.usedBy}>
    <h3 className="life-heading">{LIFE.usedBy}</h3>
    {life.usedBy.length === 0 ? (
      <p className="quiet">{LIFE.usedByNone}</p>
    ) : (
      <ul className="life-list">
        {life.usedBy.map((u) => (
          <li key={u.id}>
            <a href={u.address}>
              <span className="life-page">{u.address === life.address ? LIFE.page : u.title}</span>
              <span className="life-detail">{usedWords(u)}</span>
            </a>
          </li>
        ))}
      </ul>
    )}
  </section>
);

/** The Draft switch: a draft is left out of the built site. */
const DraftSwitch = ({
  draft,
  onSwitch,
}: {
  readonly draft: boolean;
  readonly onSwitch: (draft: boolean) => void;
}) => {
  const id = useId();
  return (
    <div className="life-switch">
      <button
        type="button"
        role="switch"
        id={id}
        className="switch"
        aria-checked={draft}
        aria-describedby={`${id}-help`}
        onClick={() => onSwitch(!draft)}
      >
        <span className="switch-track" aria-hidden="true">
          <span className="switch-thumb" />
        </span>
        <span>{LIFE.draft}</span>
      </button>
      <p className="field-help" id={`${id}-help`}>
        {LIFE.draftHelp}
      </p>
    </div>
  );
};

/** Which of an entry's steps is open. */
type Open = "duplicate" | "rename" | "delete" | undefined;

/**
 * An entry's life, for the screen it is edited on: its Draft switch, what uses it, and Duplicate,
 * Rename and Delete. A page of the site's own shows only what uses it.
 */
export const EntryLife = ({
  address,
  title,
  stamp,
  save,
}: {
  readonly address: string;
  readonly title: string;
  /** The page's file as read: its life is read again when it changes. */
  readonly stamp: string;
  readonly save: EditorProps["save"];
}) => {
  const life = useLife(address, stamp);
  const [open, setOpen] = useState<Open>();
  const part = useId();
  if (!life) return null;
  const toggle = (which: Open) => () => setOpen(open === which ? undefined : which);
  return (
    <div className="life">
      {life.kind ? (
        <DraftSwitch
          draft={life.draft}
          onSwitch={(draft) => save([{ path: ["draft"], value: draft ? true : undefined }])}
        />
      ) : null}
      <UsedBy life={life} />
      {life.kind ? (
        <>
          <div className="life-actions">
            <Step
              name={LIFE.duplicate}
              open={open === "duplicate"}
              controls={part}
              onToggle={toggle("duplicate")}
            />
            <Step
              name={LIFE.rename}
              open={open === "rename"}
              controls={part}
              onToggle={toggle("rename")}
              why={life.fixed && LIFE.renameFixed(life.fixed)}
            />
            <Step
              name={LIFE.delete}
              open={open === "delete"}
              controls={part}
              onToggle={toggle("delete")}
            />
          </div>
          {open ? (
            <Opened key={open} id={part} onClose={() => setOpen(undefined)}>
              {open === "duplicate" ? <Duplicate address={life.address} title={title} /> : null}
              {open === "rename" ? <Rename life={life} /> : null}
              {open === "delete" ? <Delete life={life} title={title} /> : null}
            </Opened>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

/** Under Details: the page's own life. */
export const DetailsLife = ({ page, save }: EditorProps) => (
  <EntryLife address={page.address} title={page.title} stamp={page.stamp} save={save} />
);

/** The kinds a page's own lists make with their New, which + New above them leaves to them. */
export const listsMake = (page: PageView | undefined): ReadonlySet<string> => {
  const kind = page && kindOfPage(page);
  const form = kind && formOf(kind);
  if (!page || (form !== "list" && form !== "lists")) return new Set();
  return new Set(
    bodyOf(page).flatMap((row) => {
      const cards = (row as Record<string, unknown> | null)?.["cards"];
      const makes = typeof cards === "string" && listedKinds(cards).find((k) => k in ONE);
      return makes ? [makes] : [];
    }),
  );
};

/**
 * Used in, for one of a page's pictures: each place it shows, as a link there, or Not used yet.
 * The one-picture view draws it.
 */
export const UsedIn = ({
  address,
  stamp,
  n,
}: {
  readonly address: string;
  readonly stamp: string | undefined;
  readonly n: number;
}) => {
  const life = useLife(address, stamp);
  if (!life) return null;
  const uses = life.pictures.filter((u) => u.n === n);
  return (
    <section className="life-part" aria-label={LIFE.usedIn}>
      <h3 className="life-heading">{LIFE.usedIn}</h3>
      {uses.length ? (
        <ul className="life-list">
          {uses.map((u) => (
            <li key={`${u.address}:${u.as}:${u.where ?? ""}`}>
              <a href={u.address}>{pictureUseWords(u)}</a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet">{LIFE.notUsed}</p>
      )}
    </section>
  );
};

/** Above the page's list: its Draft mark, and + New for each kind no list of its own makes. */
export const PageLife = ({ address, page, go }: ToolProps) => {
  const life = useLife(address, page?.stamp);
  const listed = listsMake(page);
  const makes = life?.makes.filter((kind) => !listed.has(kind)) ?? [];
  if (!life || (!life.draft && makes.length === 0)) return null;
  return (
    <div className="life-top">
      {life.draft ? <p className="life-mark">{LIFE.draftMark}</p> : null}
      {makes.map((kind) => (
        <button
          key={kind}
          type="button"
          className="life-new"
          onClick={() => {
            sessionStorage.removeItem(NEW_TITLE_KEY);
            go({ name: "tool", tool: newScreen(kind) });
          }}
        >
          + {LIFE.makeNew(ONE[kind] ?? kind)}
        </button>
      ))}
    </div>
  );
};

/** The kinds New makes, each a button that opens its form, with the words typed as its title. */
const NewKinds = ({ go, title }: { readonly go: ToolProps["go"]; readonly title?: string }) => (
  <ul className="life-kinds">
    {Object.entries(ONE).map(([kind, one]) => (
      <li key={kind}>
        <button
          type="button"
          className="life-new"
          onClick={() => {
            if (title) sessionStorage.setItem(NEW_TITLE_KEY, title);
            else sessionStorage.removeItem(NEW_TITLE_KEY);
            go({ name: "tool", tool: newScreen(kind) });
          }}
        >
          {LIFE.makeNew(one)}
        </button>
      </li>
    ))}
  </ul>
);

/** New, in the head's menu: every kind of page it makes, from any page. */
export const NewMenu = ({ go }: ToolProps) => <NewKinds go={go} />;

/** Under Search's results: a new page from the words typed, of any kind of entry. */
export const SearchNew = ({ query, go }: SearchProps) => {
  if (!query)
    return (
      <section className="life-part" aria-label={LIFE.newAny}>
        <button
          type="button"
          className="life-new"
          onClick={() => go({ name: "tool", tool: NEW_MENU })}
        >
          + {LIFE.newAny}
        </button>
      </section>
    );
  return (
    <section className="life-part" aria-label={LIFE.searchNew(query)}>
      <h3 className="life-heading">{LIFE.searchNew(query)}</h3>
      <NewKinds go={go} title={query} />
    </section>
  );
};

/** Under a body row's editor: Duplicate, which copies it in after itself. */
export const CopyRow = ({ page, row }: EditorProps) => {
  const [problem, setProblem] = useState<string>();
  const n = Number(row.id.slice("body.".length));
  return (
    <div className="life-part">
      <span className="life-line">
        <button
          type="button"
          className="life-toggle"
          onClick={() =>
            void copyRow(page.address, page.stamp, n).then((got) =>
              setProblem(got.ok ? undefined : failure(got)),
            )
          }
        >
          {LIFE.copyRow}
        </button>
        <Tip text={row.kind === "section" ? LIFE.copySection : LIFE.copyBlock} />
      </span>
      <Problem text={problem} />
    </div>
  );
};
