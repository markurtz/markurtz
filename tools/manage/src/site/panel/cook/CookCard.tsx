// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The recipe's card on the page's first screen: the Cooklang every recipe has, locked where the
 * page has it. At the Panel width it says how much it holds (its ingredients and steps); at Wide
 * and Full it shows the text itself past its facts, colored, with a hover saying the page draws its ingredients
 * and steps from it. Its title opens the editor.
 *
 * @module
 */

import { useEffect, useState } from "react";
import { type CookFile, readCook } from "../api.ts";
import { useDock } from "../kit/dock.ts";
import { Row, Tip } from "../kit/parts.tsx";
import type { RowCardProps } from "../registry.ts";
import { countsOf } from "./cooklang.ts";
import { Colors } from "./Cook.tsx";
import { COOK_WORDS } from "./words.ts";

/** The text past its facts: the steps, as the card shows them. */
export const stepsOf = (text: string): string => {
  const lines = text.split("\n");
  const end = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
  return lines
    .slice(end + 1)
    .join("\n")
    .replace(/^\s*\n/, "");
};

export const CookCard = ({ page, row, go }: RowCardProps) => {
  const dock = useDock();
  const [file, setFile] = useState<CookFile>();
  const [problem, setProblem] = useState<string>();
  const { address, stamp } = page;
  useEffect(() => {
    let live = true;
    void readCook(address)
      .then((f) => {
        if (live) {
          setFile(f);
          setProblem(undefined);
        }
        return undefined;
      })
      .catch((e: unknown) => live && setProblem(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- read again after each write
  }, [address, stamp]);
  // A read that failed says so, over a recipe read before as much as over none.
  if (problem)
    return (
      <p className="cook-card-note" role="alert">
        {problem}
      </p>
    );
  if (!file) return <p className="quiet cook-card-note">{COOK_WORDS.loading}</p>;
  const counts = countsOf(file.text);
  const name = file.file.split("/").at(-1) ?? file.file;
  const open = (): void => go({ name: "row", row: row.id });
  if (dock === "panel" || file.text.trim() === "")
    return (
      <Row
        icon="file"
        label={name}
        preview={
          file.text.trim() === ""
            ? COOK_WORDS.empty
            : COOK_WORDS.counts(counts.ingredients, counts.steps)
        }
        onOpen={open}
        sub
      />
    );
  return (
    <div className="cook-card">
      <button type="button" className="cook-card-text" onClick={open} aria-label={name}>
        <Colors text={stepsOf(file.text)} />
      </button>
      <p className="cook-card-note">
        <span>{COOK_WORDS.counts(counts.ingredients, counts.steps)}</span>
        <Tip text={COOK_WORDS.drawsFrom} />
      </p>
    </div>
  );
};
