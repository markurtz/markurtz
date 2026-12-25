<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/icons

The site's drawn icons as a library: each glyph is the monogram's chisel marker stroke in one
color, leaning 10 degrees, with ink dots at every corner and line end. One source file per glyph,
one renderer for all of them, inline SVG for pages, one sprite, and every name as a type
(`IconName`). It is private to this repository, and needs no Node at run time, so a browser bundle
can use it.

```ts
import { icon } from "@markurtz/icons";

icon("message"); // decorative: aria-hidden
icon("message", "Send a message"); // announced: role="img" with the label
```

In an Astro page, `import Icon from "@markurtz/icons/Icon.astro"` and write
`<Icon name="message" />`; a name the library doesn't have fails the type check. A name read from
content or data goes through `iconName()`, which fails the build on one it doesn't know. The
component draws a small icon from one shared sprite
(`<svg><use href="/_astro/icons.<hash>.svg#message"/></svg>`), so the drawing is fetched and cached
once for the whole site instead of repeated in every page. Add `iconSprite()` from
`@markurtz/icons/integration` to the site's `integrations` to serve the sprite; its name
(`@markurtz/icons/sprite-file`) changes with its content. A larger `size` is drawn inline.

## Development

- **A new icon** is a new file in `src/glyphs/<name>.ts` with its category, tags and polylines on
  the 24-unit grid, and one line in `src/glyphs/index.ts`. The tests check that the two agree.
- **The gallery** at `/dev/icons/` shows every icon at its three sizes while the site's dev server
  runs; the integration in `src/astro/integration.ts` adds it only to `astro dev`. Its box filters
  by name, other name or tag, a click on a name copies its `<Icon name="…" />` tag, and its button
  switches between the light and dark colors.
- **Test** with `mise run test --block icons` (or the whole `packages` block).
  `tests/helpers/today.json` holds a hash of every drawing, so a change to the renderer or a glyph
  that alters what an icon looks like fails until the hashes are updated on purpose: the failed
  test prints each changed `name/size` with its new hash, and those lines replace the old ones in
  the file once the new drawing has been looked at in the gallery.

## Files

| File                                             | What it holds                                                                            |
| :----------------------------------------------- | :--------------------------------------------------------------------------------------- |
| `src/glyphs/`                                    | One file per glyph, and `index.ts` listing them                                          |
| `src/render.ts`                                  | The one renderer: the drawing rules every glyph shares                                   |
| `src/index.ts`, `src/types.ts`, `src/aliases.ts` | `icon()`, `iconName()` and `IconName`; the source shapes; other names for the same glyph |
| `src/astro/`                                     | `Icon.astro`, the sprite and its served file, and the dev-only gallery integration       |
| `src/mark/`                                      | The monogram, `mark.svg` (exported as `@markurtz/icons/mark.svg`) and its plain form     |
| `tests/`                                         | The renderer and source tests, and `helpers/today.json`, every drawing's hash            |
