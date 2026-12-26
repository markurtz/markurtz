// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Looking places up online, as a setting: on or off, and the free GeoNames account name the
 * lookups go by. Its info hover says what is sent. Kept in this machine's own settings, never in
 * the repository; for the Settings screen to place.
 *
 * @module
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Tip } from "../kit/parts.tsx";
import { media } from "../pictures/model.ts";
import { PICK_WORDS as W } from "./words.ts";

/** How the place service stands, as the places routes say it. */
export interface OnlineState {
  readonly state: "on" | "off" | "limit" | "unreachable";
  readonly account: string | null;
  readonly off: boolean;
  readonly resumes?: number;
  readonly credit: string;
}

/** The setting. */
export const OnlineSetting = () => {
  const id = useId();
  const [now, setNow] = useState<OnlineState>();
  const [account, setAccount] = useState("");
  const [error, setError] = useState<string>();

  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  /** Reads how it stands: at first, and again on asking when that failed. */
  const read = useCallback(async (): Promise<void> => {
    try {
      const got = await media<OnlineState>("/places/online");
      if (!live.current) return;
      setError(undefined);
      setNow(got);
      setAccount(got.account ?? "");
    } catch (e) {
      if (live.current) setError(String((e as Error).message ?? e));
    }
  }, []);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- set once the tool has answered
    void read();
  }, [read]);

  // Saves go one at a time, in the order made, so a later one is never answered over by an
  // earlier one that took longer.
  const turn = useRef<Promise<unknown>>(Promise.resolve());
  const save = (body: { account?: string | null; off?: boolean }): void => {
    setError(undefined);
    turn.current = turn.current
      .then(() => media<OnlineState>("/places/online", body, "PUT"))
      .then((got) => {
        if (live.current) setNow(got);
        return got;
      })
      .catch((e: unknown) => {
        if (live.current) setError(String((e as Error).message ?? e));
      });
  };

  /** What saving the name typed would send, or nothing when it is the name kept. */
  const typedOf = (
    was: OnlineState | undefined,
    typed: string,
  ): { account: string | null; off?: boolean } | undefined =>
    // A first name turns lookups on: that is why it was typed.
    was && typed.trim() !== (was.account ?? "")
      ? { account: typed.trim() || null, ...(was.account ? {} : { off: false }) }
      : undefined;
  /** Keeps the name typed: on leaving the box, on Enter, and when the screen closes. */
  const keep = (): void => {
    const body = typedOf(now, account);
    if (body) save(body);
  };
  // A name typed and not yet kept when the screen closes (Escape, Back) is kept then.
  const last = useRef({ now, account });
  useEffect(() => {
    last.current = { now, account };
  });
  useEffect(
    () => () => {
      const body = typedOf(last.current.now, last.current.account);
      if (body) save(body);
    },
    // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps -- once, as it closes
    [],
  );

  return (
    <fieldset className="pl-online">
      <legend className="vh">{W.online}</legend>
      <label className="pl-online-on">
        <input
          type="checkbox"
          // With no account name there is nothing to ask with: it reads as off until one is set.
          checked={Boolean(now?.account) && !now?.off}
          disabled={!now?.account}
          onChange={(e) => save({ off: !e.target.checked })}
        />
        {W.online}
        <Tip text={W.onlineTip} />
      </label>
      <label htmlFor={id} className="pl-online-account">
        <span>{W.account}</span>
        <input
          id={id}
          value={account}
          placeholder={W.accountHint}
          autoComplete="off"
          spellCheck={false}
          // The name can be put right while lookups are off: that is often why they are.
          disabled={!now}
          onChange={(e) => setAccount(e.target.value)}
          onBlur={keep}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            keep();
          }}
        />
      </label>
      {now && !now.account ? <small>{W.noAccount}</small> : null}
      {now?.state === "unreachable" ? <small className="pl-limit">{W.offline}</small> : null}
      {now?.state === "limit" && now.resumes ? (
        <small className="pl-limit">
          {W.limit(
            new Date(now.resumes).toLocaleTimeString("en-US", {
              hour: "numeric",
              minute: "2-digit",
            }),
          )}
        </small>
      ) : null}
      {error ? (
        <p className="tp-error" role="alert">
          {error}
        </p>
      ) : null}
      {/* A first read that failed is asked again here: nothing else in it can be used yet. */}
      {error && !now ? (
        <button type="button" className="action" onClick={() => void read()}>
          {W.again}
        </button>
      ) : null}
      {now ? <small className="pl-credit">{now.credit}</small> : null}
    </fieldset>
  );
};

/** The setting as a screen of its own, listed in Settings beside Location history. */
export const PlacesOnline = () => (
  <div className="lh">
    <OnlineSetting />
  </div>
);
