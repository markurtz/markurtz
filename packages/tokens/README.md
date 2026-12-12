<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/tokens

The brand's colors, type and spacing, from one file. The site, the icons and the art scripts all read them from here. It is private to this repository.

```ts
import { dark, light, palette } from "@markurtz/tokens";
```

```css
@import "@markurtz/tokens/tokens.css";
```

## Development

Edit `tokens.json`, then run `mise run format`, which writes the other two. `mise run format --check` fails when they are out of step. The tests run with the site's, in `mise run web:test`.

## Files

| File | What it holds |
| :--- | :------------ |
| `tokens.json` | Every value. The only file to edit |
| `src/generate.ts` | Writes the next two from it |
| `src/tokens.css` | The values as CSS custom properties, light and dark. Generated |
| `src/index.ts` | The same values for scripts. Generated |
| `tests/` | The generator's tests |
