// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Settings' library screens: where writes go (Production or Dev), RAW files, and Storage, the media hosts'
 * upkeep for every album at once: Verify uploads, Delete old copies and Repair site data. Each
 * looks first and changes nothing until confirmed.
 *
 * @module
 */

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useEscape } from "./kit/parts.tsx";
import { media } from "./pictures/model.ts";
import { UPKEEP_WORDS as W } from "./words.ts";

/** One on-or-off setting the tool holds: read from one route, written to another, under a key. */
const useSwitch = <K extends string>(
  read: string,
  write: string,
  key: K,
): {
  readonly on: boolean | undefined;
  readonly set: (on: boolean) => Promise<void>;
  readonly error: string | undefined;
} => {
  const [on, setOn] = useState<boolean>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let live = true;
    media<Record<K, boolean>>(read, undefined)
      .then((got) => live && setOn(got[key]))
      .catch((e: unknown) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [read, key]);
  // One write at a time: a second choice made while one is on its way could answer first.
  const writing = useRef(false);
  const set = async (next: boolean): Promise<void> => {
    if (writing.current) return;
    writing.current = true;
    setError(undefined);
    try {
      setOn((await media<Record<K, boolean>>(write, { [key]: next }, "PUT"))[key]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      writing.current = false;
    }
  };
  return { on, set, error };
};

/** Settings' Writes go to: Production or Dev. */
export const WritesTo = () => {
  const { on: dev, set, error } = useSwitch("/mode", "/dev", "dev");
  const name = useId();
  return (
    <div className="up">
      <fieldset className="pl-keep" disabled={dev === undefined}>
        <legend>{W.writesName}</legend>
        {([false, true] as const).map((d) => (
          <label key={String(d)} className="pic-check">
            <input type="radio" name={name} checked={dev === d} onChange={() => void set(d)} />
            {d ? W.dev : W.production}
          </label>
        ))}
      </fieldset>
      <p className="quiet">{W.writesHelp}</p>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
};

/** What a look found, as one action shows it. */
interface Found {
  readonly id: string;
  readonly body: ReactNode;
  /** The button that runs it, when there is something to run. */
  readonly run?: { readonly label: string; readonly danger?: boolean };
  readonly done: string;
}

/** A list under a heading, when it has anything. */
const Listed = ({ title, items }: { readonly title: string; readonly items: readonly string[] }) =>
  items.length ? (
    <>
      <p>{title}</p>
      <ul className="checks" aria-label={title}>
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </>
  ) : null;

/** One upkeep action: its button and help, and once looked, what it found and its confirm. */
const Action = ({
  label,
  help,
  disabled,
  look,
}: {
  readonly label: string;
  readonly help: string;
  readonly disabled: boolean;
  readonly look: () => Promise<Found>;
}) => {
  const [found, setFound] = useState<Found>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  const [error, setError] = useState<string>();
  const hid = useId();
  // Gone from the screen, an answer still on its way sets nothing.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const doing = (what: () => Promise<void>): void => {
    setBusy(true);
    setError(undefined);
    setSaid(undefined);
    what()
      .catch((e: unknown) => here.current && setError((e as Error).message))
      .finally(() => here.current && setBusy(false));
  };
  // Escape closes what was found, as its Keep or Close does, unless it is being run.
  const sheet = useRef<HTMLFieldSetElement>(null);
  useEscape(sheet, () => busy || setFound(undefined));
  return (
    <section className="up-action" aria-labelledby={hid} aria-busy={busy}>
      <h3 id={hid} className="live-head">
        {label}
      </h3>
      <p className="quiet">{help}</p>
      <button
        type="button"
        className="action"
        disabled={disabled}
        aria-disabled={busy || undefined}
        onClick={() =>
          busy ||
          doing(async () => {
            setFound(undefined);
            setFound(await look());
          })
        }
      >
        {W.look}
      </button>
      {found ? (
        <fieldset className="cl-ask" aria-label={label} ref={sheet}>
          {found.body}
          <div className="pic-actions">
            {found.run ? (
              <button
                type="button"
                className="action"
                data-danger={found.run.danger ? true : undefined}
                aria-disabled={busy || undefined}
                onClick={() =>
                  busy ||
                  doing(async () => {
                    await media<unknown>(`/cloud/${found.id}/run`, {});
                    setFound(undefined);
                    setSaid(found.done);
                  })
                }
              >
                {found.run.label}
              </button>
            ) : null}
            <button
              type="button"
              className="action"
              aria-disabled={busy || undefined}
              onClick={() => busy || setFound(undefined)}
            >
              {found.run ? W.keep : W.close}
            </button>
          </div>
        </fieldset>
      ) : null}
      {said ? <output>{said}</output> : null}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};

/** The answers of the upkeep routes. */
interface Checked {
  readonly id: string;
  readonly check: {
    readonly host: string;
    readonly checked: number;
    readonly missing: readonly { readonly path: string; readonly name: string }[];
    readonly strays: readonly string[];
    readonly unknown?: string;
  };
}
interface Cleaned {
  readonly id: string;
  readonly cleaned: { readonly old: readonly string[]; readonly unknown?: string };
}
interface Filled {
  readonly id: string;
  readonly filled: {
    readonly items: readonly { readonly path: string; readonly added: readonly string[] }[];
  };
}

/** Verify uploads: every album's files on the host, and what the host has that none uses. */
export const lookCheck = async (): Promise<Found> => {
  const { id, check: c } = await media<Checked>("/hosts/check", {});
  const deletes = c.strays.length > 0 && !c.unknown;
  return {
    id,
    body: (
      <>
        <p>{W.checked(c.checked, c.host, c.missing.length, c.strays.length)}</p>
        <Listed title={W.missing} items={c.missing.map((m) => `${m.path}: ${m.name}`)} />
        {c.unknown ? <p className="quiet">{c.unknown}</p> : null}
        <Listed title={W.strays} items={c.strays} />
        {deletes ? <p className="quiet">{W.cantUndo}</p> : null}
      </>
    ),
    ...(deletes ? { run: { label: W.deleteStrays(c.strays.length), danger: true } } : {}),
    done: W.straysDeleted,
  };
};

/** Delete old copies: picture copies the live site hasn't used in 30 days. */
export const lookClean = async (): Promise<Found> => {
  const { id, cleaned: c } = await media<Cleaned>("/hosts/clean", {});
  return {
    id,
    body: (
      <>
        {c.unknown ? <p className="quiet">{c.unknown}</p> : null}
        <p>{W.old(c.old.length)}</p>
      </>
    ),
    ...(c.old.length ? { run: { label: W.deleteOld(c.old.length), danger: true } } : {}),
    done: W.oldDeleted,
  };
};

/** Repair site data: the previews, map pins and licenses records lack. */
export const lookFill = async (): Promise<Found> => {
  const { id, filled } = await media<Filled>("/hosts/fill", {});
  const lines = filled.items.flatMap((i) => i.added.map((a) => `${i.path}: ${a}`));
  return {
    id,
    body: lines.length ? (
      <>
        <Listed title={W.toAdd} items={lines} />
        <p className="quiet">{W.writesRecords}</p>
      </>
    ) : (
      <p>{W.nothingToRepair}</p>
    ),
    ...(lines.length ? { run: { label: W.repair(lines.length) } } : {}),
    done: W.repaired,
  };
};

/** Settings' Storage. */
export const Storage = () => {
  const { on: dev, error } = useSwitch("/mode", "/dev", "dev");
  // The public storage and the site's records have no dev copies: with Dev on, these wait.
  const off = dev !== false;
  return (
    <div className="up">
      <p className="quiet">{W.storageSays}</p>
      {dev ? <p className="quiet">{W.productionOnly}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      <Action label={W.check} help={W.checkHelp} disabled={off} look={lookCheck} />
      <Action label={W.clean} help={W.cleanHelp} disabled={off} look={lookClean} />
      <Action label={W.fill} help={W.fillHelp} disabled={off} look={lookFill} />
    </div>
  );
};
