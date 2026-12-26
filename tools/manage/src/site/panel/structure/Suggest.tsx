// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Suggestions: what an album's pictures would add outside its page, offered where they come up
 * and never written by themselves. A tag a picture carries that the site's lists lack ("New tag:
 * What › Animals › Penguins") is held off the picture's record, so the site still builds, until
 * Add puts it on the site's list; a camera or lens Toolkit lacks waits for Add to Toolkit. Each is
 * one press, and nothing outside the page changes until it is pressed.
 *
 * @module
 */

import { useEffect, useState } from "react";
import { TAG_GROUPS, type TagGroup } from "@markurtz/media-contract/records";
import { publicPaths } from "@markurtz/media-contract/tags";
import type { Picture } from "../../../app/albums/types.ts";
import type { PageView } from "../api.ts";
import { Card, Tip } from "../kit/parts.tsx";
import { media } from "../pictures/model.ts";
import type { BodyPartProps } from "../registry.ts";
import { keepFocus, useFocusBack, useKept } from "./kept.ts";
import { usePagePictures } from "./SectionCards.tsx";
import { albumOfPage, hasPictures, viewOf } from "./sections.ts";
import { SUGGEST as W, gearWords, offerName, tagWords } from "./words.ts";

/** A camera or lens Toolkit lacks: its name, its kind, and the group it would join there. */
export interface GearOffer {
  readonly name: string;
  readonly kind: "camera" | "lens";
  /** Where it would go, such as `Lenses › Telephoto`; none when Toolkit has no group for it. */
  readonly to?: string;
}

/** What the server suggests for an album: gear Toolkit lacks, and the site's tag lists. */
interface Suggested {
  readonly gear: readonly GearOffer[];
  /** The site's tag lists, by group, to read the pictures' tags against. */
  readonly lists: Readonly<Record<TagGroup, readonly string[]>>;
}

/** A tag to suggest: `group|path`, and how many of the page's pictures carry it. */
export interface TagOffer {
  readonly tag: string;
  readonly pictures: number;
}

/**
 * The tags to suggest for a page: those its pictures carry, as they leave the files, that the
 * site's lists lack, each once, with how many pictures carry it. Their records go without them
 * until they are added, so the site still builds.
 */
export const tagsToSuggest = (
  pictures: readonly Picture[],
  lists: Suggested["lists"],
): TagOffer[] => {
  const counts = new Map<string, number>();
  for (const group of TAG_GROUPS) {
    const listed = lists[group] ?? [];
    for (const p of pictures)
      // A tag held for the next Save counts: the picture carries it as it will be.
      for (const path of publicPaths(viewOf(p)[group]))
        if (!listed.includes(path)) {
          const tag = `${group}|${path}`;
          counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
  }
  return [...counts].map(([tag, n]) => ({ tag, pictures: n }));
};

/** The name the card's kept focus goes by. */
const SUGGEST_FOCUS = "suggest";

/** How long what an Add did stays said (ms). */
const SAID_MS = 60_000;

/**
 * An album's suggestions, read again with each version of its page; none for a page that holds no
 * pictures, or while they are read.
 */
export const useSuggestions = (
  page: PageView,
):
  | { tags: TagOffer[]; gear: readonly GearOffer[]; accept: Accept; added?: string | undefined }
  | undefined => {
  const album = albumOfPage(page);
  const shown = hasPictures(page);
  const pictures = usePagePictures(page);
  const [got, setGot] = useState<{ key: string; said: Suggested }>();
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  // What the last Add did is said across the reload its write brings, for a minute.
  const [last, setLast] = useKept<{ words: string; at: number } | undefined>(
    `${album}#suggest:added`,
    undefined,
  );
  const setAdded = (words: string): void => {
    // The line added goes: the focus moves on, now and once the site has reloaded.
    keepFocus(SUGGEST_FOCUS);
    setLast({ words, at: Date.now() });
  };
  // Old by the time the card is drawn, it isn't said again.
  const [drawn] = useState(() => Date.now());
  const added = last && drawn - last.at < SAID_MS ? last.words : undefined;
  const key = `${album}#${page.stamp}`;
  useEffect(() => {
    if (!shown) return undefined;
    let live = true;
    media<Suggested>(`/albums/suggest?${new URLSearchParams({ id: album })}`, undefined, "GET")
      .then((said) => live && setGot({ key, said }))
      // A page whose suggestions can't be read offers none.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [album, key, shown]);
  if (!shown || !got) return undefined;
  const accept: Accept = async (what) => {
    if (what.tag !== undefined) {
      await media("/albums/suggest/tag", { tag: what.tag });
      setAdded(W.added(offerName(tagWords(what.tag)), W.siteList));
    } else {
      const { kind, name } = what.gear;
      const went = await media<{ to: string }>("/albums/suggest/gear", { kind, name });
      setAdded(W.added(name, W.goesTo(went.to)));
    }
    setDone((d) => new Set([...d, what.tag ?? `${what.gear?.kind}|${what.gear?.name}`]));
  };
  return {
    tags: tagsToSuggest(pictures ?? [], got.said.lists).filter((t) => !done.has(t.tag)),
    gear: got.said.gear.filter((g) => !done.has(`${g.kind}|${g.name}`)),
    accept,
    added,
  };
};

/** Accepts one suggestion: a tag by `group|path`, or a camera or lens. */
type Accept = (
  what:
    | { readonly tag: string; readonly gear?: never }
    | { readonly tag?: never; readonly gear: GearOffer },
) => Promise<void>;

/** One suggestion: what it is, what it says, and its Add, which says why it failed if it does. */
const Offer = ({
  words,
  detail,
  add,
  onAdd,
}: {
  readonly words: string;
  readonly detail?: string;
  /** The button's words; none when it can't be added here (its hover says why). */
  readonly add?: string;
  readonly onAdd?: () => Promise<void>;
}) => {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  return (
    <li className="k-suggest">
      <span className="k-suggest-words">
        <b>{words}</b>
        {detail ? <span className="quiet">{detail}</span> : null}
      </span>
      {add && onAdd ? (
        <button
          type="button"
          className="pill"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setProblem(undefined);
            onAdd()
              .catch((e: unknown) => setProblem(e instanceof Error ? e.message : String(e)))
              .finally(() => setBusy(false));
          }}
        >
          {add}
        </button>
      ) : (
        <Tip text={W.noHome} />
      )}
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
    </li>
  );
};

/** The gear suggestions, as lines: each camera or lens Toolkit lacks, with Add to Toolkit. */
export const GearOffers = ({
  gear,
  accept,
}: {
  readonly gear: readonly GearOffer[];
  readonly accept: Accept;
}) =>
  gear.length ? (
    <ul className="k-suggests" aria-label={W.gear}>
      {gear.map((g) => (
        <Offer
          key={`${g.kind}|${g.name}`}
          words={gearWords(g.kind, g.name)}
          {...(g.to ? { detail: W.goesTo(g.to), add: W.addToolkit } : {})}
          onAdd={() => accept({ gear: g })}
        />
      ))}
    </ul>
  ) : null;

/** The tag suggestions, as lines: each tag the site's lists lack, with Add to the site's list. */
export const TagOffers = ({
  tags,
  accept,
}: {
  readonly tags: readonly TagOffer[];
  readonly accept: Accept;
}) =>
  tags.length ? (
    <ul className="k-suggests" aria-label={W.tags}>
      {tags.map((t) => (
        <Offer
          key={t.tag}
          words={tagWords(t.tag)}
          detail={W.onPictures(t.pictures)}
          add={W.addList}
          onAdd={() => accept({ tag: t.tag })}
        />
      ))}
    </ul>
  ) : null;

/**
 * The album's first screen, after its sections: a card of what its pictures would add outside its
 * page, when they would add anything.
 */
export const SuggestCard = ({ page }: BodyPartProps) => {
  const said = useSuggestions(page);
  // Once an Add is done its line goes: the focus moves on to the next Add, else to what was said,
  // and again once the site has reloaded for the write.
  const box = useFocusBack<HTMLDivElement>(SUGGEST_FOCUS, ".k-suggest button, .k-said");
  const added = said?.added;
  if (!said || (said.tags.length === 0 && said.gear.length === 0 && !added)) return null;
  return (
    <div className="card-box" data-card="suggest" ref={box}>
      <Card title={W.title} icon="spark" meta={<Tip text={W.why} />}>
        <TagOffers tags={said.tags} accept={said.accept} />
        <GearOffers gear={said.gear} accept={said.accept} />
        <output className="quiet k-said" tabIndex={-1}>
          {added}
        </output>
      </Card>
    </div>
  );
};
