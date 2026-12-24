// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Looking places up online, as a setting: on or off, and the free GeoNames account name the
 * lookups go by. Its info hover says what is sent. Kept in this machine's own settings, never in
 * the repository; for the Settings screen to place.
 *
 * @module
 */

import { useEffect, useId, useState } from "react";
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

  useEffect(() => {
    let live = true;
    void media<OnlineState>("/places/online")
      .then((got) => {
        if (!live) return got;
        setNow(got);
        setAccount(got.account ?? "");
        return got;
      })
      .catch((e: unknown) => live && setError(String((e as Error).message ?? e)));
    return () => {
      live = false;
    };
  }, []);

  const save = (body: { account?: string | null; off?: boolean }): void => {
    setError(undefined);
    void media<OnlineState>("/places/online", body, "PUT")
      .then((got) => {
        setNow(got);
        return got;
      })
      .catch((e: unknown) => setError(String((e as Error).message ?? e)));
  };

  return (
    <fieldset className="pl-online" disabled={!now}>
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
          disabled={Boolean(now?.off && now.account)}
          onChange={(e) => setAccount(e.target.value)}
          onBlur={() => {
            // A first name turns lookups on: that is why it was typed.
            if (now && account.trim() !== (now.account ?? ""))
              save({ account: account.trim() || null, ...(now.account ? {} : { off: false }) });
          }}
        />
      </label>
      {now && !now.account ? <small>{W.noAccount}</small> : null}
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
