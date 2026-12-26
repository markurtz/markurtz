// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The small checks of a value's shape that every reader of YAML or JSON here needs, held once.

/** Whether a value is a plain record: an object that is neither null nor a list. */
export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
