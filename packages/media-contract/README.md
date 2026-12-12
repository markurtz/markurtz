<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/media-contract

What the media tools write and the site and the client Worker read: names, shapes and link tokens, kept in one place so the two sides can't drift. It is private to this repository.

```ts
import { keys, viewOf } from "@markurtz/media-contract/gallery";
import { signToken, verifyToken } from "@markurtz/media-contract/token";
```

## Development

Plain functions with no dependencies, so they run in a browser, a Worker and Node alike. The tests run with the site's, in `mise run web:test`. A change here can change how files already in a bucket, or links already sent, are read: keep the old ones working.

## Files

| File | What it holds |
| :--- | :------------ |
| `src/files.ts` | The names of a photo's and a film's files on the media host |
| `src/gallery.ts` | A client gallery's shape, its files' places in the private bucket, and the part of it one link sees |
| `src/token.ts` | Signing and checking client and share links |
| `tests/` | Each file's tests |
