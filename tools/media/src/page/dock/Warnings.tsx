// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { Section } from "../shared/Section.tsx";
import { useStore } from "../store/store.ts";
import type { WarningGroup } from "./warnings.ts";

/** The Warnings drawer: each kind folds, with its lines, and a click picks its pictures. */
export const WarningsDrawer = (props: { readonly groups: readonly WarningGroup[] }) => {
  const [, store] = useStore((s) => s.album);
  return (
    <section className="pending-part" aria-label="Warnings">
      {props.groups.length === 0 && <p className="muted">Nothing needs a look.</p>}
      {props.groups.map((g) => (
        <Section
          key={g.id}
          id={`warnings.${g.id}`}
          title={g.title}
          summary={g.lines.length}
          actions={
            g.pictures.length > 0 ? (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                aria-label={`Pick the pictures: ${g.title}`}
                onClick={() => store.select(g.pictures)}
              >
                Pick {g.pictures.length}
              </button>
            ) : undefined
          }
        >
          <ul className="problems">
            {g.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Section>
      ))}
    </section>
  );
};
