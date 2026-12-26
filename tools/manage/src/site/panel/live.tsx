// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's live side: Changes and Publish at the foot, and Needs you, History and Activity in
 * the head's menu. Changes lists what differs from live by page and field, each with Undo, and
 * the checks in the way; Publish says what goes live, runs, and follows its pull request until it
 * is live. Each reads again after every write the panel makes and each file heard changing.
 *
 * @module
 */

import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type CatchUp,
  type ChangesView,
  type Happening,
  type Need,
  type PageChanges,
  type PageCheck,
  type Publishing,
  type ShownChanges,
  ACTIVITY,
  historyPath,
  NEEDS,
  readCatchUp,
  readChanges,
  readJson,
  readPublished,
  readPublishing,
  clearPublishing,
  type Standing,
  startCatchUp,
  startPublish,
  deleteNewPage,
  putBack,
  takeBack,
  takeBackPlan,
  type TakeBackPlan,
  undoAll,
  undoChange,
  withHeld,
} from "./api.ts";
import { Icon } from "./icon.tsx";
import { albumOf, onHeldKept } from "./pictures/model.ts";
import { type Choosing, heldOn, type Line, linesIn, PageCard } from "./changed.tsx";
import { allNeeds, usePictureNeeds } from "./needed.ts";
import { filesOf, lookAt, type Waiting, writeLooked } from "./originals.ts";
import { usePublishAs } from "./publishAs.ts";
import { addFoot, addScreen, type ToolProps } from "./registry.ts";
import { keepPlace, type Screen } from "./state.ts";
import { UndoEdit, usePictureEdits } from "./undo.tsx";
import { CHANGED_WORDS as CW, LIVE_WORDS as W } from "./words.ts";

/** How long Publish's run is asked after, and its pull request's checks. */
export const RUN_MS = 1000;
export const CHECKS_MS = 5000;

/** Changes as the foot and its screens share it: read once for each write or change heard. */
interface Shared {
  readonly view?: ChangesView;
  readonly error?: string;
}

/** Where the last Changes read waits for the next page load, and how long it serves there. */
const KEPT_KEY = "manage:changes";
const KEPT_MS = 60_000;

/** The last Changes read in this tab, while fresh: a page load shows it while it reads again. */
export const keptView = (now: number = Date.now()): Shared => {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEPT_KEY) ?? "null") as {
      view?: ChangesView;
      at?: number;
    } | null;
    return kept?.view && typeof kept.at === "number" && now - kept.at < KEPT_MS
      ? { view: kept.view }
      : {};
  } catch {
    return {};
  }
};

/** Keeps a Changes read for the next page load. */
const keepView = (view: ChangesView): void => {
  try {
    sessionStorage.setItem(KEPT_KEY, JSON.stringify({ view, at: Date.now() }));
  } catch {
    // Read afresh, then.
  }
};

let shared: Shared = keptView();
const hearers = new Set<() => void>();
let asking: { key: number; done: Promise<void> } | undefined;
/** The newest ask, by count: an answer to an older one is dropped, however late it lands. */
let asks = 0;

/** Reads Changes again, once for each key however many parts ask. */
export const askChanges = (key: number): Promise<void> => {
  if (asking?.key === key) return asking.done;
  asks += 1;
  const mine = asks;
  const done = readChanges()
    .then((view) => {
      if (!Array.isArray(view.changes)) throw new Error("Changes gave no list");
      if (mine !== asks) return undefined;
      shared = { view: withHeld(view) };
      keepView(view);
      return undefined;
    })
    .catch((e: Error) => {
      if (mine === asks) shared = { ...shared, error: e.message };
    });
  const settled = done.finally(() => {
    // Only the newest read's end means none is on its way.
    if (mine !== asks) return;
    asking = undefined;
    for (const h of hearers) h();
  });
  asking = { key, done: settled };
  return settled;
};

/** Where focus goes after an undo, kept for a page load the undo causes. */
const LAND_KEY = "manage:undo-land";

/** Keeps, or forgets, which Undo focus lands on once an undo is done. */
const landAfter = (at: number | undefined, now: number = Date.now()): void => {
  if (at === undefined) sessionStorage.removeItem(LAND_KEY);
  else sessionStorage.setItem(LAND_KEY, JSON.stringify({ at, t: now }));
};

/** The Undo an undo before this page load left focus for, while fresh; taken once. */
const landingNow = (now: number = Date.now()): number | undefined => {
  const text = sessionStorage.getItem(LAND_KEY);
  sessionStorage.removeItem(LAND_KEY);
  try {
    const kept = JSON.parse(text ?? "null") as { at?: number; t?: number } | null;
    return typeof kept?.at === "number" && typeof kept.t === "number" && now - kept.t < KEPT_MS
      ? kept.at
      : undefined;
  } catch {
    return undefined;
  }
};

/** Forgets what was read, as a test starts afresh. */
export const forgetChanges = (): void => {
  sessionStorage.removeItem(KEPT_KEY);
  shared = {};
  asking = undefined;
  asks += 1;
};

/** Each read asked after held picture edits were kept: its own key, so it is read again. */
let keptReads = 0;

// One hearer for the tab, however many parts read Changes.
onHeldKept(() => {
  keptReads -= 1;
  void askChanges(keptReads);
});

/** Changes, read again whenever `changed` moves, and when picture edits are kept for Publish. */
const useChanges = (changed: number): Shared => {
  useEffect(() => {
    void askChanges(changed);
  }, [changed]);
  return useSyncExternalStore(
    (heard) => {
      hearers.add(heard);
      return () => hearers.delete(heard);
    },
    () => shared,
  );
};

/** The settings' key among the parts: no folder is spelled this way. */
const SETTINGS_KEY = "\u0000settings";

/** A folder's key among the parts (`` is Home), or the settings', which have no folder. */
const keyOf = (folder: string | null | undefined): string => folder ?? SETTINGS_KEY;

/** A part's key, in a list, in a tie and among the parts unticked. */
const partKey = (p: PageChanges): string => keyOf(p.folder);

/**
 * The one count of changes waiting, as the foot, the Changes screen and any stage bar say it:
 * the whole site's, or one page's card's by its folder ("" for Home). None until read.
 */
export const useChangeCount = (changed: number, folder?: string): number | undefined => {
  const { view } = useChanges(changed);
  if (!view) return undefined;
  if (folder === undefined) return countOf(view.changes);
  const page = view.changes.find((p) => partKey(p) === keyOf(folder));
  return page ? countOf([page]) : 0;
};

/** How many changes wait: the lines Changes shows, each page's as its card counts them. */
export const countOf = (changes: readonly PageChanges[]): number =>
  changes.reduce((n, p) => n + linesIn(p), 0);

/**
 * Which parts the next Publish takes: every part Changes lists unless it is unticked here. Kept
 * for the tab's life, so Changes and Publish agree; a part that comes new is ticked.
 */
let skipped: ReadonlySet<string> = new Set();
const choosers = new Set<() => void>();

/** The parts unticked for the next Publish, followed as they change. */
const useChoice = (): ReadonlySet<string> =>
  useSyncExternalStore(
    (heard) => {
      choosers.add(heard);
      return () => choosers.delete(heard);
    },
    () => skipped,
  );

/** Ticks or unticks a part for the next Publish. */
const choose = (keys: readonly string[], chosen: boolean): void => {
  const next = new Set(skipped);
  for (const key of keys)
    if (chosen) next.delete(key);
    else next.add(key);
  skipped = next;
  for (const heard of choosers) heard();
};

/**
 * Every part that needs `p` to go with it, followed through: unticking `p` takes them with it,
 * so a page moved, or one a page names, can be held back with all that goes with it.
 */
const needersOf = (view: ChangesView, p: PageChanges): PageChanges[] => {
  const byTie = new Map(view.changes.map((q) => [partKey(q), q]));
  const out = new Set([p]);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of view.ties ?? []) {
      const from = byTie.get(keyOf(t.page));
      const to = byTie.get(keyOf(t.needs));
      if (from && to && out.has(to) && !out.has(from)) {
        out.add(from);
        grew = true;
      }
    }
  }
  return [...out];
};

/** Forgets the parts unticked, as a test starts afresh. */
export const forgetChoice = (): void => {
  skipped = new Set();
};

/** What Publish takes, and why each part it doesn't take, or takes anyway, is so. */
interface Choice {
  /** Every part going, those ticked and those they need. */
  readonly going: readonly PageChanges[];
  /** Parts left here: unticked, or drafts still to fill in. */
  readonly staying: readonly PageChanges[];
  /** For each part going though unticked, the title of a part that needs it. */
  readonly neededBy: ReadonlyMap<string, string>;
  /** Drafts still to fill in, by part key. */
  readonly unfilled: ReadonlySet<string>;
  /** For each part that can't go because it needs a draft still to fill in, that draft's title. */
  readonly waitsOn: ReadonlyMap<string, string>;
}

/** What Publish takes from what Changes lists and the parts unticked. */
export const choiceOf = (view: ChangesView, unticked: ReadonlySet<string>): Choice => {
  const unfilled = new Set((view.unfilled ?? []).map(keyOf));
  const byTie = new Map(view.changes.map((p) => [partKey(p), p]));
  // What can't go, as the tool has it: each draft still to fill in, and every part that needs
  // one, followed through. Publish would be refused with any of them in it.
  const waitsOn = new Map<string, string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const t of view.ties ?? []) {
      const from = byTie.get(keyOf(t.page));
      const to = byTie.get(keyOf(t.needs));
      if (!from || !to || unfilled.has(partKey(from)) || waitsOn.has(partKey(from))) continue;
      const draft = unfilled.has(partKey(to)) ? nameOf(to) : waitsOn.get(partKey(to));
      if (draft === undefined) continue;
      waitsOn.set(partKey(from), draft);
      grew = true;
    }
  }
  const going = new Set(
    view.changes.filter(
      (p) => !unticked.has(partKey(p)) && !unfilled.has(partKey(p)) && !waitsOn.has(partKey(p)),
    ),
  );
  const neededBy = new Map<string, string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const t of view.ties ?? []) {
      const from = byTie.get(keyOf(t.page));
      const to = byTie.get(keyOf(t.needs));
      if (from && to && going.has(from) && !going.has(to)) {
        going.add(to);
        grew = true;
      }
    }
  }
  // A part a part going needs can't be unticked while that part goes.
  for (const t of view.ties ?? []) {
    const from = byTie.get(keyOf(t.page));
    const to = byTie.get(keyOf(t.needs));
    if (from && to && from !== to && going.has(from) && !neededBy.has(partKey(to)))
      neededBy.set(partKey(to), nameOf(from));
  }
  return {
    going: view.changes.filter((p) => going.has(p)),
    staying: view.changes.filter((p) => !going.has(p)),
    neededBy,
    unfilled,
    waitsOn,
  };
};

/** A part's tick on its card, when more than one part is listed. */
const choosingOf = (
  view: ChangesView,
  c: ReturnType<typeof choiceOf>,
  p: PageChanges,
): Choosing | undefined => {
  if (view.changes.length < 2) return undefined;
  const key = partKey(p);
  const needer = c.neededBy.get(key);
  return {
    chosen: c.going.includes(p),
    needed: needer,
    waits: c.unfilled.has(key)
      ? W.fillFirst
      : c.waitsOn.has(key)
        ? W.waitsOn(c.waitsOn.get(key) as string)
        : undefined,
    dependent: c.waitsOn.has(key),
    onChoose: (on) => choose(on ? [key] : needersOf(view, p).map(partKey), on),
  };
};

/**
 * The pull request Publish opened or added to last, followed until it is live or closed, whatever
 * screen shows: the foot says where it stands, and Changes reads again once it merged (the tool
 * fetches main then). Failed checks can be run again, so a failure is followed on too.
 */
interface Following {
  readonly number: number;
  readonly standing?: Standing;
}

let following: Following | undefined;
const followers = new Set<() => void>();
let followTimer: ReturnType<typeof setTimeout> | undefined;
let lookedForRun = false;

/** Whether a pull request moves no more: live, or closed. */
const ended = (s: Standing | undefined): boolean =>
  s !== undefined && (s.state === "closed" || (s.state === "merged" && s.live));

/** Asks where the followed pull request stands, and again until it ends. */
const askFollowed = async (n: number): Promise<void> => {
  const now = await readPublished(n).catch(() => undefined);
  if (following?.number !== n) return;
  if (now) {
    const merged = following.standing?.state === "merged";
    following = { number: n, standing: now };
    if (now.state === "merged" && !merged) void askChanges(-Date.now());
    for (const f of followers) f();
  }
  if (!ended(now)) followTimer = setTimeout(() => void askFollowed(n), CHECKS_MS);
};

/** Follows a pull request, in place of any followed before. */
export const follow = (number: number): void => {
  if (following?.number === number) return;
  clearTimeout(followTimer);
  following = { number };
  for (const f of followers) f();
  void askFollowed(number);
};

/** Forgets the pull request followed, as a test starts afresh. */
export const forgetFollowing = (): void => {
  clearTimeout(followTimer);
  following = undefined;
  lookedForRun = false;
};

/** The pull request followed; at first, the one the tool's last Publish made, if it has one. */
const useFollowing = (): Following | undefined => {
  useEffect(() => {
    if (lookedForRun) return;
    lookedForRun = true;
    readPublishing()
      .then((run) => {
        if (run.state === "done" && following === undefined) follow(run.published.number);
        return undefined;
      })
      .catch(() => undefined);
  }, []);
  return useSyncExternalStore(
    (heard) => {
      followers.add(heard);
      return () => followers.delete(heard);
    },
    () => following,
  );
};

/** A page's name in Changes: its title, Home's, or the settings. */
const nameOf = (p: PageChanges): string => (p.folder === undefined ? W.settings : p.title);

/** Whether Publish brings a page in or takes it away: its page.yaml added or removed. */
const comingOf = (p: PageChanges): string | undefined => {
  const how = p.files.find((f) => f.file === `${p.folder}/page.yaml`)?.how;
  return how === "added" ? W.pageNew : how === "removed" ? W.pageGone : undefined;
};

/** A page's name, and whether it is new or going, in a list or a heading. */
const Named = ({ page }: { page: PageChanges }) => {
  const coming = comingOf(page);
  return (
    <>
      {nameOf(page)}
      {coming ? <span className="quiet">{` · ${coming}`}</span> : null}
    </>
  );
};

/**
 * Opens a place: a screen of the page the panel shows, or another page's, which the site goes to
 * with the panel kept on that screen.
 */
const openAt = (props: ToolProps, address: string, screen: Screen): void => {
  if (address === props.address) return props.go(screen);
  keepPlace({ address, screen });
  globalThis.location.assign(address);
  return undefined;
};

/** How this machine says a time; made once, for every line of History and Activity. */
const TIME = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A time, as this machine says it. */
const when = (at: string): string => {
  const time = new Date(at);
  // A time that is none is shown as written: a formatter throws on it.
  return Number.isNaN(time.getTime()) ? at : TIME.format(time);
};

/** A list of checks, each opening its row. */
const CheckList = ({
  props,
  checks,
  label,
}: {
  readonly props: ToolProps;
  readonly checks: readonly PageCheck[];
  readonly label: string;
}) => (
  <ul className="live-list" aria-label={label}>
    {checks.map((f) => (
      <li key={`${f.address} ${f.row} ${f.message}`}>
        <button
          type="button"
          className="live-item"
          data-warn={f.warn ? "" : undefined}
          onClick={() => openAt(props, f.address, { name: "row", row: f.row })}
        >
          <span className="row-name">{f.title}</span>
          <span className="live-detail">{f.message}</span>
        </button>
      </li>
    ))}
  </ul>
);

/** What a refusal to bring this copy up to date says, and the files it names. */
const refusalOf = (now: Extract<CatchUp, { state: "refused" }>): ReactNode => {
  if (now.why === "branch") return <p className="quiet">{W.onBranch(now.branch)}</p>;
  if (now.why === "ahead") return <p className="quiet">{W.ahead}</p>;
  return (
    <>
      <p className="quiet">{W.differs}</p>
      <ul className="checks" aria-label={W.differs}>
        {now.files.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    </>
  );
};

/**
 * Bringing this copy up to date once main moved on (a Publish merged): asked again whenever
 * Changes is, offered as one button, and never run by itself.
 */
const CatchingUp = ({ view }: { readonly view: ChangesView }) => {
  const [now, setNow] = useState<CatchUp>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  const told = useRef<HTMLOutputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const landing = useRef(false);
  // Done, focus goes to the button if it is still there, else to what was said.
  useEffect(() => {
    if (busy || !landing.current) return;
    landing.current = false;
    (button.current ?? told.current)?.focus();
  });
  useEffect(() => {
    let live = true;
    readCatchUp()
      .then((got) => live && setNow(got))
      .catch(() => live && setNow(undefined));
    // Gone, or asked again: an answer still on its way sets nothing.
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- asked again with Changes
  }, [view]);
  const go = async (): Promise<void> => {
    setBusy(true);
    setSaid(undefined);
    try {
      const done = await startCatchUp();
      setNow(done);
      if (done.state === "done") {
        setSaid(W.caughtUp);
        void askChanges(-Date.now());
      }
    } catch (e) {
      setSaid(`${W.unreadable}: ${(e as Error).message}`);
    }
    landing.current = true;
    setBusy(false);
  };
  const behind = now && now.state !== "current" && now.state !== "done" && now.commits > 0;
  return (
    <>
      <output className="live-said" aria-live="polite" tabIndex={-1} ref={told}>
        {busy ? W.catchingUp : (said ?? "")}
      </output>
      {behind ? (
        <section className="live-part">
          <h3 className="live-head">{W.behind(now.commits)}</h3>
          {now.state === "refused" ? refusalOf(now) : null}
          <div className="live-actions">
            <button
              type="button"
              className="action"
              ref={button}
              disabled={busy}
              onClick={() => void go()}
            >
              {W.catchUp}
            </button>
          </div>
        </section>
      ) : null}
    </>
  );
};

/** How many of the files outside the content folder that differ are named. */
const CODE_SHOWN = 5;

/** The checks in Publish's way, files main changed too, and held marks, as Changes and Publish show them. */
const Checks = ({ props, view }: { readonly props: ToolProps; readonly view: ChangesView }) => (
  <>
    <CatchingUp view={view} />
    {view.dev ? (
      <section className="live-part" data-failed="">
        <h3 className="live-head">{W.devOn}</h3>
        <p className="quiet">{W.devWait}</p>
      </section>
    ) : null}
    {view.code.length ? (
      <section className="live-part" data-failed="">
        <h3 className="live-head">{W.code}</h3>
        <p className="quiet">{W.codeWait}</p>
        <ul className="checks" aria-label={W.code}>
          {view.code.slice(0, CODE_SHOWN).map((f) => (
            <li key={f}>{f}</li>
          ))}
          {view.code.length > CODE_SHOWN ? (
            <li>{W.codeMore(view.code.length - CODE_SHOWN)}</li>
          ) : null}
        </ul>
      </section>
    ) : null}
    {view.clashes.length ? (
      <section className="live-part">
        <h3 className="live-head">{W.clashes}</h3>
        <p className="quiet">{W.clashesWait}</p>
        <ul className="checks" aria-label={W.clashes}>
          {view.clashes.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </section>
    ) : null}
    {view.failed.length ? (
      <section className="live-part" data-failed="">
        <h3 className="live-head">{W.failing(view.failed.length)}</h3>
        <p className="quiet">{W.failingWait}</p>
        <CheckList props={props} checks={view.failed} label={W.failing(view.failed.length)} />
      </section>
    ) : null}
    {view.warnings.length ? (
      <section className="live-part">
        <h3 className="live-head">{W.held}</h3>
        <p className="quiet">{W.heldWarn}</p>
        <CheckList props={props} checks={view.warnings} label={W.held} />
      </section>
    ) : null}
  </>
);

/** Changes: what differs from live, by page and field, each with Undo, then Undo all. */
const ChangesScreen = (props: ToolProps) => {
  const { view, error } = useChanges(props.changed);
  const choice = useChoice();
  const [moved, setMoved] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** The new page whose Delete waits on its question. */
  const [deleting, setAsking] = useState<PageChanges>();
  const [told, setTold] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const deleteAsk = useRef<HTMLButtonElement>(null);
  const ask = useRef<HTMLFieldSetElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const said = useRef<HTMLOutputElement>(null);
  /**
   * Where focus lands once an undo is done: the Undo now in its place, or what is left. An undo
   * that reloads the page leaves it for the page that comes: it is found there, while fresh.
   */
  const [landed] = useState(landingNow);
  const land = useRef<number | "said" | undefined>(landed);
  useEffect(() => {
    if (busy || land.current === undefined || !view) return;
    const at = land.current;
    land.current = undefined;
    const left = [
      ...(root.current?.querySelectorAll<HTMLButtonElement>("button[data-undo]") ?? []),
    ];
    const to = at === "said" ? undefined : (left[Math.min(at, left.length - 1)] ?? opener.current);
    (to ?? said.current)?.focus();
  });
  // While an undo runs, Changes can be read again and the Undo pressed drawn anew: focus stays
  // in reach, on the Undo in its place, so a key pressed meanwhile isn't lost.
  const waiting = useRef<number>(undefined);
  useEffect(() => {
    const at = waiting.current;
    const here = root.current;
    if (!busy || at === undefined || !here) return;
    const top = here.getRootNode() as Document | ShadowRoot;
    if (here.contains(top.activeElement)) return;
    const left = [...here.querySelectorAll<HTMLButtonElement>("button[data-undo]")];
    (left[Math.min(at, left.length - 1)] ?? said.current)?.focus();
  });
  // The question in view, its safe answer focused.
  // Left by Keep or Escape: back on Undo all, once the question is gone.
  const back = useRef(false);
  useEffect(() => {
    if (!confirming) {
      if (back.current) opener.current?.focus();
      back.current = false;
      return;
    }
    ask.current?.scrollIntoView?.({ block: "nearest" });
    keep.current?.focus();
  }, [confirming]);
  // A Delete's question: its Keep focused; left by Keep or Escape, back on Delete.
  const askedFor = useRef<string>(undefined);
  useEffect(() => {
    if (deleting) {
      askedFor.current = deleting.folder;
      deleteAsk.current?.scrollIntoView?.({ block: "nearest" });
      deleteAsk.current?.focus();
      return;
    }
    const was = askedFor.current;
    askedFor.current = undefined;
    if (was === undefined || land.current !== undefined) return;
    root.current
      ?.querySelector<HTMLButtonElement>(`button[data-delete="${CSS.escape(was)}"]`)
      ?.focus();
  }, [deleting]);
  if (!view) return <p className="quiet">{error ? `${W.unreadable}: ${error}` : W.reading}</p>;
  /** Leaves the question: back to Undo all. */
  const cancel = (): void => {
    back.current = true;
    setConfirming(false);
  };
  /** Escape answers the question with Keep: the screen stays. */
  const escape = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  };
  /** Escape answers a Delete's question with Keep. */
  const keepPage = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    setAsking(undefined);
  };
  /** Deletes a new page, its files kept in the trash for Activity to put back. */
  const remove = async (page: PageChanges): Promise<void> => {
    setAsking(undefined);
    setBusy(true);
    try {
      const after = await deleteNewPage(
        page.folder ?? "",
        page.files.map((f) => ({ file: f.file, ...(f.stamp ? { stamp: f.stamp } : {}) })),
      );
      setMoved(after === undefined);
      setTold(after === undefined ? undefined : W.deleted(page.title));
      setFailed(undefined);
    } catch (e) {
      setMoved(false);
      setTold(undefined);
      setFailed((e as Error).message);
    }
    await askChanges(-Date.now());
    land.current = "said";
    setBusy(false);
  };
  // Each card's Undo answers nothing while one runs.
  const undo = async (from: HTMLButtonElement, line: Line): Promise<void> => {
    const at = [...(root.current?.querySelectorAll("button[data-undo]") ?? [])].indexOf(from);
    landAfter(Math.max(at, 0));
    waiting.current = Math.max(at, 0);
    setBusy(true);
    try {
      const after = await undoChange(line.file.file, line.file.stamp, line.field?.path, line.said);
      setMoved(after === undefined);
      setFailed(undefined);
    } catch (e) {
      setMoved(false);
      setFailed((e as Error).message);
    }
    await askChanges(-Date.now());
    land.current = Math.max(at, 0);
    waiting.current = undefined;
    landAfter(undefined);
    setBusy(false);
  };
  const all = async (): Promise<void> => {
    setConfirming(false);
    setBusy(true);
    try {
      const after = await undoAll(
        view.changes.flatMap((p) =>
          p.files.map((f) => ({ file: f.file, ...(f.stamp ? { stamp: f.stamp } : {}) })),
        ),
      );
      setMoved(after === undefined);
      setFailed(undefined);
    } catch (e) {
      setMoved(false);
      setFailed((e as Error).message);
    }
    await askChanges(-Date.now());
    land.current = "said";
    setBusy(false);
  };
  // What goes and what waits is worked out once for the list, not once a card.
  const chosen = choiceOf(view, choice);
  return (
    <div ref={root}>
      <output className="live-said" aria-live="polite" tabIndex={-1} ref={said}>
        {busy ? W.undoing : moved ? W.moved : failed ? `${W.unreadable}: ${failed}` : (told ?? "")}
      </output>
      {view.changes.length === 0 ? <p className="quiet">{W.none}</p> : null}
      <Checks props={props} view={view} />
      {view.changes.map((p) => (
        <PageCard
          key={partKey(p)}
          page={p}
          name={<Named page={p} />}
          title={nameOf(p)}
          checks={view.failed.filter((c) => p.address !== undefined && c.address === p.address)}
          busy={busy}
          choosing={choosingOf(view, chosen, p)}
          onOpen={
            p.address ? () => openAt(props, p.address as string, { name: "page" }) : undefined
          }
          onOpenPictures={
            p.address
              ? () => openAt(props, p.address as string, { name: "row", row: "pictures" })
              : undefined
          }
          onUndo={(from, line) => void undo(from, line)}
          onDelete={() => setAsking(p)}
        >
          {deleting !== undefined && deleting.folder === p.folder ? (
            <fieldset className="live-ask">
              <legend>{W.deleteAsk(p.title)}</legend>
              <div className="live-actions">
                <button
                  type="button"
                  className="action"
                  data-danger=""
                  onKeyDown={keepPage}
                  onClick={() => void remove(p)}
                >
                  {W.deleteNew}
                </button>
                <button
                  type="button"
                  className="action"
                  ref={deleteAsk}
                  onKeyDown={keepPage}
                  onClick={() => setAsking(undefined)}
                >
                  {W.keep}
                </button>
              </div>
            </fieldset>
          ) : null}
        </PageCard>
      ))}
      {view.changes.some((p) => p.files.length > 0) ? (
        confirming ? (
          <fieldset className="live-ask" ref={ask}>
            <legend>{W.undoAllAsk}</legend>
            <div className="live-actions">
              <button
                type="button"
                className="action"
                data-danger=""
                onKeyDown={escape}
                onClick={() => void all()}
              >
                {W.undoAll}
              </button>
              <button
                type="button"
                className="action"
                ref={keep}
                onKeyDown={escape}
                onClick={cancel}
              >
                {W.keep}
              </button>
            </div>
          </fieldset>
        ) : (
          <div className="live-actions">
            <button
              type="button"
              className="action"
              ref={opener}
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              {W.undoAll}
            </button>
          </div>
        )
      ) : null}
    </div>
  );
};

/** Where a pull request stands, in words. */
const standingWords = (s: Standing): string => {
  switch (s.state) {
    case "checking":
      return W.checking(s.passed, s.running);
    case "failed":
      return W.checksFailed(s.failed);
    case "merged":
      return s.live ? W.live : W.merging;
    default:
      return W.closed;
  }
};

/** The pages going whose picture edits Publish writes first, as a key that moves when they do. */
const heldKey = (going: readonly ShownChanges[]): string =>
  going
    .filter((p) => p.folder !== undefined && heldOn(p) > 0)
    .map((p) => `${p.folder}\u0000${heldOn(p)}`)
    .join("\u0001");

/** What the pages going hold for their photo files, looked at before Publish writes it. */
type Looked = { readonly key: string } & (
  | { readonly waiting: readonly Waiting[] }
  | { readonly error: string }
);

/** Publish: what goes live and what stands in the way, then its run, then its pull request. */
const PublishScreen = (props: ToolProps) => {
  const { view, error } = useChanges(props.changed);
  const unticked = useChoice();
  const [run, setRun] = useState<Publishing>();
  const [unread, setUnread] = useState<string>();
  // From the press until the tool says the run started: a second press does nothing.
  const [starting, setStarting] = useState<"originals" | "publish">();
  const [looked, setLooked] = useState<Looked>();
  // The photo files written when nothing else was left to publish.
  const [wrote, setWrote] = useState<number>();
  const followed = useFollowing();
  const result = useRef<HTMLAnchorElement>(null);

  // The run, asked after while it runs: it goes on in the tool if the panel closes. Asked again only
  // as the run's state moves. A read that fails is said and tried again: the next good one clears it.
  const state = run?.state;
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async (): Promise<void> => {
      const now = await readPublishing().catch((e: Error) => {
        if (live) {
          setUnread(e.message);
          timer = setTimeout(() => void ask(), RUN_MS);
        }
        return undefined;
      });
      if (!live || !now) return;
      setUnread(undefined);
      setRun(now);
      if (now.state === "running") timer = setTimeout(() => void ask(), RUN_MS);
      else if (now.state === "done") {
        follow(now.published.number);
        void askChanges(-Date.now());
      }
    };
    if (state === undefined || state === "running") void ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [state]);

  // The run's result, focused once it shows: the button pressed is gone.
  const number = run?.state === "done" ? run.published.number : undefined;
  useEffect(() => {
    if (number !== undefined) result.current?.focus();
  }, [number]);
  const standing = followed?.number === number ? followed?.standing : undefined;

  // The picture edits the pages going hold, looked at as the list of them moves: Publish writes
  // them into the photo files first, and says which files before it does.
  const holding = view ? heldKey(choiceOf(view, unticked).going) : "";
  useEffect(() => {
    if (holding === "") return undefined;
    let live = true;
    const folders = holding.split("\u0001").map((part) => part.split("\u0000")[0] as string);
    Promise.all(folders.map(lookAt)).then(
      (waiting) => live && setLooked({ key: holding, waiting }),
      (e: Error) => live && setLooked({ key: holding, error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [holding]);
  const looks = holding !== "" && looked?.key === holding ? looked : undefined;

  const go = async (): Promise<void> => {
    try {
      // The edits waiting go into the photo files first; one that can't be written stops here.
      const waiting = looks && "waiting" in looks ? looks.waiting : [];
      if (waiting.length) {
        setStarting("originals");
        const failed: string[] = [];
        const site: string[] = [];
        for (const w of waiting) {
          // oxlint-disable-next-line no-await-in-loop -- a page's files at a time
          const left = await writeLooked(w);
          failed.push(...left.files);
          site.push(...left.site);
        }
        // The writes may have moved a record: what goes is what Changes lists now.
        await askChanges(-Date.now());
        if (failed.length || site.length) {
          setRun({ state: "failed", message: W.originalsFailed(failed, site) });
          return;
        }
      }
      setStarting("publish");
      // Exactly what this screen shows going, at these versions: the tool refuses if they moved.
      const now = waiting.length ? shared.view : view;
      const files = (now ? choiceOf(now, unticked).going : []).flatMap((p) =>
        p.files.map((f) => ({ file: f.file, ...(f.stamp ? { stamp: f.stamp } : {}) })),
      );
      if (files.length === 0) {
        // Only the photo files had anything waiting: they are written, and nothing goes live.
        setRun(undefined);
        setWrote(new Set(waiting.flatMap(filesOf)).size);
        return;
      }
      setRun(await startPublish(files));
    } catch (e) {
      setRun({ state: "failed", message: (e as Error).message });
    } finally {
      setStarting(undefined);
    }
  };

  // Done: the run is put aside in the tool, so this screen, and the next Publish, start afresh. The
  // pull request is still followed.
  const finish = async (): Promise<void> => {
    await clearPublishing().catch(() => undefined);
    props.go({ name: "page" });
  };

  const lost = unread ? <p role="alert">{`${W.unreadable}: ${unread}`}</p> : null;
  if (starting === "originals")
    return (
      <output className="live-said" aria-live="polite">
        {W.writingOriginals}
      </output>
    );
  if (run?.state === "running")
    return (
      <>
        {lost}
        <output className="live-said" aria-live="polite">
          {`${W.running} ${run.step}`}
        </output>
      </>
    );
  if (run?.state === "done") {
    const p = run.published;
    return (
      <>
        <p>
          <a
            className="live-link"
            href={p.url}
            target="_blank"
            rel="noopener noreferrer"
            ref={result}
          >
            {p.opened ? W.opened(p.number) : W.addedTo(p.number)}
            <Icon name="arrow-up-right" />
          </a>
        </p>
        {p.uploaded.lost.length ? <p className="quiet">{W.lost(p.uploaded.lost)}</p> : null}
        {p.unmerged ? <p className="quiet">{W.unmerged(p.unmerged)}</p> : null}
        {p.unnamed ? <p className="quiet">{W.unnamed(p.unnamed)}</p> : null}
        {run.unlogged ? <p className="quiet">{W.unlogged(run.unlogged)}</p> : null}
        <output
          className="live-said"
          aria-live="polite"
          data-live={standing?.state === "merged" && standing.live ? "" : undefined}
        >
          {standing ? standingWords(standing) : W.reading}
        </output>
        <div className="live-actions">
          <button type="button" className="action" onClick={() => void finish()}>
            {W.done}
          </button>
        </div>
      </>
    );
  }
  if (!view) return <p className="quiet">{error ? `${W.unreadable}: ${error}` : W.reading}</p>;
  const { going, staying } = choiceOf(view, unticked);
  const pages = going.filter((p) => p.folder !== undefined);
  const failing = inTheWay(view, going);
  // A page listed for its held edits alone has no file to send: its edits are what Publish does.
  const nothing = going.every((p) => p.files.length === 0 && heldOn(p) === 0);
  const blocked =
    nothing ||
    failing.length > 0 ||
    view.clashes.length > 0 ||
    view.code.length > 0 ||
    view.dev ||
    // The photo files Publish writes are listed before it may start.
    (holding !== "" && !(looks && "waiting" in looks)) ||
    starting !== undefined;
  return (
    <>
      {lost}
      {run?.state === "failed" ? (
        <p className="live-said" role="alert">{`${W.failedRun}: ${run.message}`}</p>
      ) : null}
      {wrote === undefined ? null : (
        <output className="live-said" aria-live="polite">
          {W.originalsOnly(wrote)}
        </output>
      )}
      {view.changes.length === 0 ? <p className="quiet">{W.none}</p> : null}
      <Checks props={props} view={{ ...view, failed: failing }} />
      {going.length ? (
        <section className="live-part">
          <h3 className="live-head">{W.pagesGo}</h3>
          <ul className="live-list" aria-label={W.pagesGo}>
            {going.map((p) => (
              <li className="live-line" key={partKey(p)}>
                <Named page={p} />
                <span className="quiet">{` · ${CW.count(linesIn(p))}`}</span>
              </li>
            ))}
          </ul>
          {holding === "" ? null : looks === undefined ? (
            <p className="quiet">{W.originalsLooking}</p>
          ) : "error" in looks ? (
            <p role="alert">{W.originalsUnread(looks.error)}</p>
          ) : (
            looks.waiting.map((w) => (
              <div key={w.folder}>
                <p>
                  {W.originalsFirst(
                    w.held.length,
                    filesOf(w).length,
                    w.cloud?.pictures.length ?? 0,
                  )}
                </p>
                <ul className="live-list" aria-label={W.originalsFiles}>
                  {filesOf(w).map((name) => (
                    <li className="live-line" key={name}>
                      {name}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
          {view.staged ? <p className="quiet">{W.staged(view.staged)}</p> : null}
          <p className="quiet">{W.steps}</p>
        </section>
      ) : null}
      {staying.length ? (
        <section className="live-part">
          <h3 className="live-head">{W.staying}</h3>
          <ul className="live-list" aria-label={W.staying}>
            {staying.map((p) => (
              <li className="live-line" key={partKey(p)}>
                <Named page={p} />
              </li>
            ))}
          </ul>
          <div className="live-actions">
            <button
              type="button"
              className="action"
              onClick={() => props.go({ name: "tool", tool: "changes" })}
            >
              {W.chooseAgain}
            </button>
          </div>
        </section>
      ) : null}
      <div className="live-actions">
        <button
          type="button"
          className="action"
          data-primary=""
          disabled={blocked}
          onClick={() => void go()}
        >
          {W.goLive(pages.length, pages.length < going.length)}
        </button>
      </div>
    </>
  );
};

/**
 * The failing checks in the way of what goes: those on a page going, and, when the settings or a
 * page that comes or goes is among them, any page's (another page may point at it).
 */
export const inTheWay = (view: ChangesView, going: readonly PageChanges[]): PageCheck[] => {
  const folders = new Set(going.flatMap((p) => (p.folder === undefined ? [] : [p.folder])));
  const every = going.some(
    (p) =>
      p.folder === undefined ||
      p.files.some((f) => f.file === `${p.folder}/page.yaml` && f.how !== "changed"),
  );
  const listed = new Set(view.changes.flatMap((p) => (p.folder === undefined ? [] : [p.folder])));
  return view.failed.filter((c) => folders.has(c.page) || (every && !listed.has(c.page)));
};

/** Changes, at the foot: how many, and how many checks fail. */
const ChangesPart = (props: ToolProps) => {
  const { view, error } = useChanges(props.changed);
  // A client gallery's pictures go by Send, never by Publish: the site's count there misleads.
  const as = usePublishAs();
  // The tool refused or can't read: nothing to count or publish; the screen says why.
  if (as || (error && !view)) return null;
  const n = view ? countOf(view.changes) : 0;
  const failing = view?.failed.length ?? 0;
  return (
    <button
      type="button"
      className="action"
      aria-busy={view ? undefined : true}
      aria-label={[`${W.changes}: ${view ? n : W.reading}`, failing ? W.failing(failing) : ""]
        .filter(Boolean)
        .join(", ")}
      onClick={() => props.go({ name: "tool", tool: "changes" })}
    >
      <span>{W.changes}</span>
      <span className="count">{view ? n : "…"}</span>
      {failing ? (
        <span className="count" data-failed="">
          {failing}
        </span>
      ) : null}
    </button>
  );
};

/** A followed pull request in a word or two, for the foot. */
const footWords = (s: Standing | undefined): string | undefined => {
  if (s === undefined) return W.footReading;
  if (s.state === "checking") return W.footChecking;
  if (s.state === "failed") return W.footFailed;
  if (s.state === "merged" && !s.live) return W.footMerging;
  return undefined;
};

/** Publish, at the foot, with where its pull request stands until it is live. */
const PublishPart = (props: ToolProps) => {
  const followed = useFollowing();
  const { view, error } = useChanges(props.changed);
  const choice = useChoice();
  const as = usePublishAs();
  // A client gallery open: its Publish is Send.
  if (as)
    return (
      <button type="button" className="action" data-primary="" onClick={as.go}>
        {as.label}
      </button>
    );
  if (error && !view) return null;
  const words = followed ? footWords(followed.standing) : undefined;
  // It says what it sends: the pages ticked in Changes, and the settings when they go.
  const going = view ? choiceOf(view, choice).going : [];
  const pages = going.filter((p) => p.folder !== undefined).length;
  const label = W.goLive(pages, pages < going.length);
  return (
    <button
      type="button"
      className="action"
      data-primary=""
      aria-label={words ? `${label}, ${W.footPr(followed?.number as number, words)}` : undefined}
      onClick={() => props.go({ name: "tool", tool: "publish" })}
    >
      {label}
      {words ? (
        <span
          className="count"
          data-failed={followed?.standing?.state === "failed" ? "" : undefined}
        >
          {`#${followed?.number as number} ${words}`}
        </span>
      ) : null}
    </button>
  );
};

/** A list read from the tool at a path, again whenever the panel writes or hears a change. */
const useRead = <T,>(path: string, changed: number | string) => {
  const [got, setGot] = useState<{ value?: T; error?: string }>({});
  useEffect(() => {
    let live = true;
    readJson<T>(path).then(
      (value) => live && setGot({ value }),
      (e: Error) => live && setGot({ error: e.message }),
    );
    return () => {
      live = false;
    };
    // Read again for each write or change heard, which `changed` counts.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- as above
  }, [path, changed]);
  return got;
};

/** A deleted page's Put back: its files come back from the trash, then the list reads again. */
const PutBack = ({ h, onDone }: { readonly h: Happening; readonly onDone: () => void }) => {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  if (!h.trash) return null;
  const trash = h.trash;
  const back = async (): Promise<void> => {
    setBusy(true);
    try {
      await putBack(trash);
      setFailed(undefined);
      await askChanges(-Date.now());
      onDone();
    } catch (e) {
      setFailed((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <span className="live-actions">
      <button
        type="button"
        className="action"
        disabled={busy}
        aria-label={W.putBackOf(h.what)}
        onClick={() => void back()}
      >
        {W.putBack}
      </button>
      {failed ? (
        <span className="live-detail" role="alert">
          {failed}
        </span>
      ) : null}
    </span>
  );
};

/** A live Publish's Take back: opens the pull request that puts its pages back, for Mark to merge. */
const TakeBack = ({ h, onDone }: { readonly h: Happening; readonly onDone: () => void }) => {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  /** What goes back, read first: the question waits on it. */
  const [plan, setPlan] = useState<TakeBackPlan>();
  const [opened, setOpened] = useState<{ number: number; url: string }>();
  const keepButton = useRef<HTMLButtonElement>(null);
  const asker = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (plan) keepButton.current?.focus();
  }, [plan]);
  const number = h.kind === "publish" && h.url ? Number(/\/pull\/(\d+)$/.exec(h.url)?.[1]) : NaN;
  if (!Number.isInteger(number)) return null;
  const run = async (step: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await step();
      setFailed(undefined);
    } catch (e) {
      setFailed((e as Error).message);
    }
    setBusy(false);
  };
  const ask = (): Promise<void> => run(async () => setPlan(await takeBackPlan(number)));
  const back = (): Promise<void> =>
    run(async () => {
      setOpened(await takeBack(number));
      setPlan(undefined);
      onDone();
    });
  const keep = (): void => {
    setPlan(undefined);
    requestAnimationFrame(() => asker.current?.focus());
  };
  const escape = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      // The question takes Escape: the panel's own, on the page, would step back from History too.
      e.stopPropagation();
      keep();
    }
  };
  if (plan)
    return (
      <fieldset className="live-ask">
        <legend>{W.takeBackAsk(plan.number, plan.title)}</legend>
        <ul className="checks">
          {plan.files.map((f) => (
            <li key={f.file}>{W.takeBackFile(f.file, f.added)}</li>
          ))}
        </ul>
        <div className="live-actions">
          <button
            type="button"
            className="action"
            data-danger=""
            aria-disabled={busy || undefined}
            onKeyDown={escape}
            onClick={busy ? undefined : () => void back()}
          >
            {W.takeBackGo}
          </button>
          <button
            type="button"
            className="action"
            ref={keepButton}
            aria-disabled={busy || undefined}
            onKeyDown={escape}
            onClick={busy ? undefined : keep}
          >
            {W.keepLive}
          </button>
        </div>
        {failed ? (
          <span className="live-detail" role="alert">
            {failed}
          </span>
        ) : null}
      </fieldset>
    );
  return (
    <span className="live-actions">
      {opened ? (
        <a className="live-link" href={opened.url} target="_blank" rel="noopener noreferrer">
          {W.takenBack(opened.number)}
        </a>
      ) : (
        <button
          type="button"
          className="action"
          ref={asker}
          aria-disabled={busy || undefined}
          aria-label={W.takeBackOf(h.what)}
          onClick={busy ? undefined : () => void ask()}
        >
          {W.takeBack}
        </button>
      )}
      {failed ? (
        <span className="live-detail" role="alert">
          {failed}
        </span>
      ) : null}
    </span>
  );
};

/** Needs you: failing checks, held marks and draft pictures across the site, page by page. */
const NeedsScreen = (props: ToolProps) => {
  const { value, error } = useRead<Need[]>(NEEDS, props.changed);
  const pictures = usePictureNeeds(props.changed);
  if (!value) return <p className="quiet">{error ? `${W.unreadable}: ${error}` : W.reading}</p>;
  const every = allNeeds(value, pictures.needs ?? []);
  const reading = pictures.reading ? (
    <p className="quiet" aria-live="polite">
      {W.readingPictures}
    </p>
  ) : null;
  if (every.length === 0) return reading ?? <p className="quiet">{W.noNeeds}</p>;
  const pages = [...new Set(every.map((n) => n.address))];
  return (
    <>
      {pages.map((address) => {
        const here = every.filter((n) => n.address === address);
        const title = (here[0] as Need).title;
        return (
          <section className="live-part" key={address}>
            <h3 className="live-head">{title}</h3>
            <ul className="live-list" aria-label={title}>
              {here.map((n) => (
                <li key={`${n.kind} ${n.row} ${n.message}`}>
                  <button
                    type="button"
                    className="live-item"
                    data-warn={n.kind === "failed" || n.kind === "blocked" ? undefined : ""}
                    onClick={() => openAt(props, n.address, { name: "row", row: n.row })}
                  >
                    <span className="row-name">{W.needKinds[n.kind]}</span>
                    <span className="live-detail">{n.message}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {reading}
    </>
  );
};

/** One line of History or Activity: what happened, when, and what can be done about it after. */
const Line = ({
  h,
  children,
  after,
}: {
  readonly h: Pick<Happening, "at" | "what" | "url" | "who"> & {
    readonly kind: Happening["kind"] | "edit";
  };
  readonly children?: ReactNode;
  readonly after?: ReactNode;
}) => (
  <li className="live-happened">
    <span className="row-name">{W.happened[h.kind]}</span>
    <time className="live-detail" dateTime={h.at}>
      {when(h.at)}
    </time>
    {children}
    <span className="live-what">
      {h.url ? (
        <a className="live-link" href={h.url} target="_blank" rel="noopener noreferrer">
          {h.what}
        </a>
      ) : (
        h.what
      )}
      {h.who ? <span className="live-detail">{` · ${h.who}`}</span> : null}
    </span>
    {after}
  </li>
);

/**
 * The page's History: its saves, syncs, publishes and commits, and its pictures' edits each with
 * Undo, newest first.
 */
const HistoryScreen = (props: ToolProps) => {
  const [read, readAgain] = useState(0);
  const { value, error } = useRead<Happening[]>(
    historyPath(props.address),
    `${props.changed} ${read}`,
  );
  const album = props.page?.file ? albumOf(props.page.folder) : undefined;
  const { edits, again } = usePictureEdits(album, props.changed);
  if (!value) return <p className="quiet">{error ? `${W.unreadable}: ${error}` : W.reading}</p>;
  const lines = [
    ...value.map((h) => ({ at: h.at, h })),
    ...edits.map((e) => ({ at: e.at, e })),
  ].toSorted((a, b) => b.at.localeCompare(a.at));
  if (lines.length === 0) return <p className="quiet">{W.noHistory}</p>;
  return (
    <ul className="live-list" aria-label={W.history}>
      {lines.map((l) =>
        "h" in l ? (
          <Line
            key={`${l.h.at} ${l.h.kind} ${l.h.what}`}
            h={l.h}
            after={
              l.h.kind === "publish" ? (
                <TakeBack h={l.h} onDone={() => readAgain((n) => n + 1)} />
              ) : (
                <PutBack h={l.h} onDone={() => readAgain((n) => n + 1)} />
              )
            }
          />
        ) : (
          <Line
            key={l.e.id}
            h={{ at: l.e.at, kind: "edit", what: l.e.title }}
            after={<UndoEdit entry={l.e} onDone={again} />}
          />
        ),
      )}
    </ul>
  );
};

/** Activity: what happened across the site, newest first, each opening its page. */
const ActivityScreen = (props: ToolProps) => {
  const [read, readAgain] = useState(0);
  const { value, error } = useRead<Happening[]>(ACTIVITY, `${props.changed} ${read}`);
  if (!value) return <p className="quiet">{error ? `${W.unreadable}: ${error}` : W.reading}</p>;
  if (value.length === 0) return <p className="quiet">{W.noActivity}</p>;
  return (
    <ul className="live-list" aria-label={W.activity}>
      {value.map((h) => (
        <Line
          key={`${h.at} ${h.kind} ${h.what} ${h.folder ?? ""}`}
          h={h}
          after={<PutBack h={h} onDone={() => readAgain((n) => n + 1)} />}
        >
          {h.address ? (
            <button
              type="button"
              className="live-link"
              onClick={() => openAt(props, h.address as string, { name: "page" })}
            >
              {h.title}
            </button>
          ) : null}
        </Line>
      ))}
    </ul>
  );
};

/** Puts Changes and Publish in the foot and Needs you, History and Activity in the menu. */
export const addLive = (): void => {
  addFoot({ id: "changes", order: 1, Part: ChangesPart });
  addFoot({ id: "publish", order: 2, Part: PublishPart });
  addScreen({ id: "changes", name: W.changes, order: 0, menu: false, Screen: ChangesScreen });
  addScreen({ id: "publish", name: W.publish, order: 0, menu: false, Screen: PublishScreen });
  addScreen({ id: "needs", name: W.needs, order: 1, Screen: NeedsScreen });
  addScreen({ id: "history", name: W.history, order: 2, Screen: HistoryScreen });
  addScreen({ id: "activity", name: W.activity, order: 3, Screen: ActivityScreen });
};
