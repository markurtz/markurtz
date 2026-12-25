<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/tokens

The brand's colors, type and spacing, from one file. The site, the icons, the art scripts and the Site manager all read them from here. Its tests check every text color at 4.5:1 and every border, focus ring and mark at 3:1 on the surfaces it sits on, in both themes. A focus ring inside a band (`--color-band`) uses `--focus-ring-band`, since the link color is too dark on the light theme's band. It is private to this repository.

```ts
import { dark, light, palette } from "@markurtz/tokens";
```

```css
@import "@markurtz/tokens/tokens.css";
```

## Development

Edit `tokens.json`, then run `mise run format`, which writes the other two. `mise run format --check` fails when they are out of step. Its tests run in `mise run test --block packages`.

## Files

| File              | What it holds                                                  |
| :---------------- | :------------------------------------------------------------- |
| `tokens.json`     | Every value. The only file to edit                             |
| `src/generate.ts` | Writes the next two from it                                    |
| `src/tokens.css`  | The values as CSS custom properties, light and dark. Generated |
| `src/index.ts`    | The same values for scripts. Generated                         |
| `tests/`          | The generator's tests                                          |
