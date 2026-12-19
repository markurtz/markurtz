// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { answer, api, useMode } from "../api.ts";
import { useShell } from "../shell/context.ts";
import { Listed, useAsked } from "./Confirm.tsx";

/** Runs a kept cloud preview. */
const runKept = (id: string) => answer(api.cloud[":id"].run.$post({ param: { id }, json: {} }));

/** The Host upkeep drawer: check, clean up and fill in, each previewed before it does anything. */
export const HostsTool = () => {
  const { tell } = useShell();
  const job = useAsked((text) => tell({ text }));
  // The public host and the site's records have no dev host: with Dev on, these wait.
  const dev = useMode().data?.dev === true;
  const busy = job.busy || dev;
  return (
    <div className="hosts">
      <p className="muted">
        Each looks first and shows what it would do; nothing changes until you confirm.
      </p>
      {dev && (
        <p className="callout warn">
          Dev is on. These work on the public host and the site&apos;s records, which have no dev
          host: switch Dev off to use them.
        </p>
      )}
      <div className="cloud-actions">
        <button
          type="button"
          className="btn btn--sm"
          disabled={busy}
          onClick={() =>
            job.ask(async () => {
              const kept = await answer(api.hosts.check.$post({ json: {} }));
              const c = kept.check;
              const strays = c.strays.length > 0 && !c.unknown;
              return {
                body: (
                  <>
                    <p>
                      {c.checked} items on {c.host}: {c.missing.length} files missing,{" "}
                      {c.strays.length} strays.
                    </p>
                    <Listed
                      title="Missing"
                      items={c.missing.map((m) => `${m.path}: ${m.name}`)}
                      tone="problem"
                    />
                    {c.unknown && <p className="callout warn">{c.unknown}</p>}
                    <Listed title="Stray files" items={c.strays} tone="warn" />
                  </>
                ),
                ...(strays ? { label: `Delete ${c.strays.length} strays`, danger: true } : {}),
                run: () => runKept(kept.id),
                done: "Strays deleted",
              };
            })
          }
        >
          Check the host
        </button>
        <button
          type="button"
          className="btn btn--sm"
          disabled={busy}
          onClick={() =>
            job.ask(async () => {
              const kept = await answer(api.hosts.clean.$post());
              const c = kept.cleaned;
              return {
                body: (
                  <>
                    {c.unknown && <p className="callout warn">{c.unknown}</p>}
                    <p>
                      {c.old.length
                        ? `${c.old.length} old copies no release has used for 30 days.`
                        : "Nothing to clean up."}
                    </p>
                  </>
                ),
                ...(c.old.length ? { label: `Delete ${c.old.length} copies`, danger: true } : {}),
                run: () => runKept(kept.id),
                done: "Host cleaned up",
              };
            })
          }
        >
          Clean up
        </button>
        <button
          type="button"
          className="btn btn--sm"
          disabled={busy}
          onClick={() =>
            job.ask(async () => {
              const kept = await answer(api.hosts.fill.$post({ json: {} }));
              const lines = kept.filled.items.flatMap((i) => i.added.map((a) => `${i.path} ${a}`));
              return {
                body: lines.length ? (
                  <Listed title="Adds" items={lines} />
                ) : (
                  <p>Every record has its previews, pins and licenses.</p>
                ),
                ...(lines.length ? { label: "Fill them in" } : {}),
                run: () => runKept(kept.id),
                done: "Records filled in",
              };
            })
          }
        >
          Fill in records
        </button>
      </div>
      {job.view}
    </div>
  );
};
