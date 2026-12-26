<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/media-contract

What the Site manager writes and the site and the client Worker read: names, shapes and link tokens, kept in one place so the two sides can't drift. It is private to this repository.

```ts
import { keys, viewOf } from "@markurtz/media-contract/gallery";
import { signToken, verifyToken } from "@markurtz/media-contract/token";
import { recordSchema, shownFiles } from "@markurtz/media-contract/records";
```

## Development

Plain functions that run in a browser, a Worker and Node alike; only `records.ts` has a dependency (zod, for the records' schema). Its tests run in `mise run test --block packages`. A change here can change how files already in a bucket, or links already sent, are read: keep the old ones working.

## Files

| File             | What it holds                                                                                                                                                                   |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/files.ts`   | The names of a photo's, a film's (1080p and 4K) and a download's files on the media host                                                                                        |
| `src/gear.ts`    | Cameras' and lenses' names, so a photo's (`Canon EOS R5m2`) and Toolkit's (`EOS R5 Mark II`) match                                                                              |
| `src/gallery.ts` | A client gallery's shape, its files' places in the private bucket, and the part of it one link sees                                                                             |
| `src/headers.ts` | The response headers the site's files and the client Worker's answers send alike: HSTS                                                                                          |
| `src/limits.ts`  | The waits the client Worker gives in Retry-After (a minute, an hour, a day), which the portal reads to word its answer                                                          |
| `src/token.ts`   | Signing and checking client and share links                                                                                                                                     |
| `src/time.ts`    | Days and clock times as records and pages write them: each part's range, and whether a day is one the calendar has                                                              |
| `src/tags.ts`    | Tags as Lightroom keeps them (Who, What and Scene paths split by `\|`), the public part of a path, pets, and model releases                                                     |
| `src/records.ts` | Items' media records (`src/content/<page folder>/media.yaml`): page paths, folders, file numbers and keys, the record's schema, and the order an item's page shows its files in |
| `tests/`         | Each file's tests                                                                                                                                                               |
