// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The hosts' upkeep: checking every item's files are on the host, cleaning up old copies, and
 * filling in records. Every job is previewed first; its button runs exactly what the preview
 * showed.
 *
 * @module
 */

import { answer, api } from "./api.ts";
import { Drawer } from "./shared/Overlays.tsx";
import { Listed, type Tell, usePreview } from "./sync/jobs.tsx";

/** The hosts' upkeep: check, clean up and fill in, each previewed. */
export const HostDrawer = (props: { readonly onClose: () => void; readonly onTell: Tell }) => {
  const job = usePreview(props.onTell);
  return (
    <Drawer label="The hosts" onClose={props.onClose}>
      <div className="cloud-body">
        <p className="muted">
          Each looks first and shows what it would do; nothing changes until you confirm.
        </p>
        <div className="cloud-actions">
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() =>
              job.ask(async () => {
                const kept = await answer(api.hosts.check.$post({ json: {} }));
                const c = kept.check;
                return {
                  kept,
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
                  label:
                    c.strays.length && !c.unknown ? `Delete ${c.strays.length} strays` : "Done",
                  danger: c.strays.length > 0 && !c.unknown,
                  done: c.strays.length && !c.unknown ? "Strays deleted" : "Host checked",
                };
              })
            }
          >
            Check the host
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() =>
              job.ask(async () => {
                const kept = await answer(api.hosts.clean.$post());
                const c = kept.cleaned;
                return {
                  kept,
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
                  label: c.old.length ? `Delete ${c.old.length} copies` : "Done",
                  danger: c.old.length > 0,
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
            disabled={job.busy}
            onClick={() =>
              job.ask(async () => {
                const kept = await answer(api.hosts.fill.$post({ json: {} }));
                const lines = kept.filled.items.flatMap((i) =>
                  i.added.map((a) => `${i.path} ${a}`),
                );
                return {
                  kept,
                  body: lines.length ? (
                    <Listed title="Adds" items={lines} />
                  ) : (
                    <p>Every record has its previews, pins and licenses.</p>
                  ),
                  label: lines.length ? "Fill them in" : "Done",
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
    </Drawer>
  );
};
