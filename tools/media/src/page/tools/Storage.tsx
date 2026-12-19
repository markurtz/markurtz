// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useState } from "react";
import { answer, api, useMode } from "../api.ts";
import { ActionRow } from "../shared/ActionRow.tsx";
import { countText } from "../shared/Progress.tsx";
import { useShell } from "../shell/context.ts";
import { Listed, useAsked } from "./Confirm.tsx";

/** Runs a kept cloud preview. */
const runKept = (id: string) => answer(api.cloud[":id"].run.$post({ param: { id }, json: {} }));

/** A count and its noun, such as "1 file" or "3 files". */
const many = (n: number, one: string, more = `${one}s`): string =>
  `${countText(n)} ${n === 1 ? one : more}`;

/**
 * Settings' Storage: the site's file storage, for every album at once. Verify uploads, Delete old
 * copies and Repair site data each preview first and change nothing until confirmed.
 */
export const Storage = () => {
  const { tell } = useShell();
  const job = useAsked((text) => tell({ text }));
  // The preview and result show under the action that asked for them.
  const [pressed, setPressed] = useState<"verify" | "old" | "repair">();
  // The public storage and the site's records have no dev copies: with Dev on, these wait.
  const dev = useMode().data?.dev === true;
  const busy = job.busy || dev;
  return (
    <section className="settings-part" aria-labelledby="settings-storage">
      <h3 id="settings-storage">Storage</h3>
      <p className="muted">
        The site&apos;s file storage, all albums. Each action previews first; nothing changes until
        you confirm.
      </p>
      {dev && <p className="callout warn">Production only. Switch to Production to use these.</p>}
      <ActionRow
        label="Verify uploads"
        help="Checks every album's files are in storage, and lists missing and leftover files."
        disabled={busy}
        onClick={() => {
          setPressed("verify");
          job.ask(async () => {
            const kept = await answer(api.hosts.check.$post({ json: {} }));
            const c = kept.check;
            const deletes = c.strays.length > 0 && !c.unknown;
            return {
              body: (
                <>
                  <p>
                    Checked {many(c.checked, "item")} on {c.host}: {many(c.missing.length, "file")}{" "}
                    missing, {many(c.strays.length, "leftover file")}.
                  </p>
                  <Listed
                    title="Missing"
                    items={c.missing.map((m) => `${m.path}: ${m.name}`)}
                    tone="problem"
                  />
                  {c.unknown && <p className="callout warn">{c.unknown}</p>}
                  <Listed title="Leftover files" items={c.strays} tone="warn" />
                  {deletes && (
                    <p className="muted">
                      Deleting removes them from the site&apos;s storage. It can&apos;t be undone.
                    </p>
                  )}
                </>
              ),
              ...(deletes
                ? {
                    label: `Delete ${many(c.strays.length, "leftover file")}`,
                    danger: true,
                  }
                : {}),
              run: () => runKept(kept.id),
              done: "Leftover files deleted",
            };
          });
        }}
      >
        {pressed === "verify" && job.view}
      </ActionRow>
      <ActionRow
        label="Delete old copies"
        help="Deletes old picture copies no site release has used in 30 days."
        disabled={busy}
        onClick={() => {
          setPressed("old");
          job.ask(async () => {
            const kept = await answer(api.hosts.clean.$post());
            const c = kept.cleaned;
            return {
              body: (
                <>
                  {c.unknown && <p className="callout warn">{c.unknown}</p>}
                  <p>
                    {c.old.length
                      ? `${many(c.old.length, "old copy", "old copies")} unused for 30 days. Deleting can't be undone.`
                      : "No old copies to delete."}
                  </p>
                </>
              ),
              ...(c.old.length
                ? { label: `Delete ${many(c.old.length, "copy", "copies")}`, danger: true }
                : {}),
              run: () => runKept(kept.id),
              done: "Old copies deleted",
            };
          });
        }}
      >
        {pressed === "old" && job.view}
      </ActionRow>
      <ActionRow
        label="Repair site data"
        help="Rebuilds missing previews, map pins and licenses in every album's site record."
        disabled={busy}
        onClick={() => {
          setPressed("repair");
          job.ask(async () => {
            const kept = await answer(api.hosts.fill.$post({ json: {} }));
            const lines = kept.filled.items.flatMap((i) => i.added.map((a) => `${i.path}: ${a}`));
            return {
              body: lines.length ? (
                <>
                  <Listed title="To add" items={lines} />
                  <p className="muted">Writes to the site records.</p>
                </>
              ) : (
                <p>Nothing to repair.</p>
              ),
              ...(lines.length ? { label: `Repair ${many(lines.length, "item")}` } : {}),
              run: () => runKept(kept.id),
              done: "Site data repaired",
            };
          });
        }}
      >
        {pressed === "repair" && job.view}
      </ActionRow>
    </section>
  );
};
