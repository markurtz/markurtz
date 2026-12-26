<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/tokens

The brand's colors, type and spacing, from one file. The site, the icons, the art scripts and the Site manager all read them from here. Its tests check every text color at 4.5:1 and every border, focus ring and mark at 3:1 on the surfaces it sits on, in both themes. `--focus-ring-band` is the ring for a control on a band (`--color-band`), since the link color is too dark on the light theme's band; nothing on the site sits on a band today, so it and the band colors are kept for when one does. It is private to this repository.

```ts
import { dark, light, palette } from "@markurtz/tokens";
```

```css
@import "@markurtz/tokens/tokens.css";
```

## Development

Edit `tokens.json`, then run `mise run format`, which writes the other two. `mise run format --check` fails when they are out of step. Its tests run in `mise run test --block packages`.

## Files

| File              | What it holds                                                                                                                     |
| :---------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| `tokens.json`     | The colors, type, spacing, sizes and motion. The file to edit                                                                     |
| `src/generate.ts` | Writes the next two from it, and holds the values made of other tokens: the line heights, the overlay shadows and the focus rings |
| `src/tokens.css`  | The values as CSS custom properties, light and dark. Generated                                                                    |
| `src/index.ts`    | The same values for scripts. Generated                                                                                            |
| `tests/`          | The generator's tests                                                                                                             |
