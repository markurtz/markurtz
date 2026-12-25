// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The lists of words page.yaml takes that need no schema to read: the short form's reader takes
// them from here, so it loads without Zod.

/** How a page opens. */
export const LAYOUTS = ["behind", "film", "side", "plain"] as const;

/** The Cooklang files a page may have beside page.yaml, and so the `file` a cook row names. */
export const COOK_FILES = ["recipe", "guide"] as const;
