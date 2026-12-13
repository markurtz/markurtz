// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A Lab project's structured data: schema.org HowTo as JSON-LD, for a project whose steps are
 * written. Search engines no longer show HowTo results, but the vocabulary is live and other
 * readers use it. Its supplies, tools, steps, time, cost, yield, license and files come from the
 * project's `.build` file.
 *
 * @module
 */

import { absolute } from "./config";
import type { Project, ProjectSection } from "./content";
import { unmark } from "./held";
import type { PageContext } from "./html";
import { isoSpan, materialText, minutesOf, waitText } from "./project-units";
import { siteConfig } from "../site.config";

/** The address of an SPDX license's page. */
export const spdxUrl = (id: string): string => `https://spdx.org/licenses/${id}.html`;

/**
 * The HowTo block, or nothing for a project without written steps.
 *
 * @param w The project.
 * @param ctx The page, for the photo's address.
 */
export const projectLd = (w: Project, ctx: PageContext): Record<string, unknown> | undefined => {
  const m = w.make;
  if (m.sections.length === 0) return undefined;
  const page = absolute(`lab/projects/${w.slug}/`);
  const steps = (s: ProjectSection) =>
    s.items.flatMap((it) =>
      it.kind === "tip"
        ? []
        : [
            {
              "@type": "HowToStep",
              text: it.parts
                .map((p) =>
                  p.kind === "text"
                    ? p.text
                    : p.kind === "tool"
                      ? p.name
                      : p.kind === "timer"
                        ? waitText(p.amount)
                        : (m.materials[p.index]?.name ?? ""),
                )
                .join("")
                .trim(),
            },
          ],
    );
  const named = m.sections.some((s) => s.name);
  const minutes = m.time === undefined ? undefined : minutesOf(m.time);
  return {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: unmark(w.title),
    description: unmark(w.desc),
    ...(w.img ? { image: [new URL(ctx.src(w.img), page).href] } : {}),
    author: { "@type": "Person", name: siteConfig.name },
    datePublished: String(w.year),
    ...(minutes === undefined ? {} : { totalTime: isoSpan(minutes) }),
    ...(m.cost
      ? {
          estimatedCost: {
            "@type": "MonetaryAmount",
            currency: m.cost.currency,
            value: m.cost.amount,
          },
        }
      : {}),
    ...(m.makes ? { yield: m.makes } : {}),
    license: spdxUrl(m.license.docs),
    supply: m.materials.map((s) => ({
      "@type": "HowToSupply",
      name: s.name,
      ...(s.amount ? { requiredQuantity: materialText(s.amount, 1, m.units) } : {}),
    })),
    ...(m.tools.length > 0
      ? { tool: m.tools.map((name) => ({ "@type": "HowToTool", name })) }
      : {}),
    step: named
      ? m.sections.map((s) => ({
          "@type": "HowToSection",
          name: s.name ?? unmark(w.title),
          itemListElement: steps(s),
        }))
      : m.sections.flatMap(steps),
    // A sample's files aren't there to download.
    ...(m.files.length > 0 && !m.sample
      ? {
          associatedMedia: m.files.map((f) => ({
            "@type": "MediaObject",
            name: f.label ?? f.file,
            contentUrl: absolute(f.path),
            encodingFormat: f.mime,
            license: spdxUrl(f.license),
          })),
        }
      : {}),
  };
};
