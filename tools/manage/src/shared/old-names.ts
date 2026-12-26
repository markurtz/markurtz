// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The settings' names before they began with `MANAGE_`. None is read: one still set would be
 * passed over in silence, and without `MANAGE_DRIVER=r2` a Send goes to a folder on this machine.
 * So a command refuses to start while one is set.
 *
 * @module
 */

/** What followed `MEDIA_` in each old name, as it follows `MANAGE_` now. */
const RENAMED = [
  "DRIVER",
  "CLIENT_DIR",
  "LOCAL",
  "SITE",
  "STAGED",
  "GEONAMES",
  "PDFTOPPM",
  "FFMPEG",
  "FFPROBE",
  "EXIFTOOL",
  "E2E",
] as const;

/** What to say of the old names set, each with its new one; undefined when none is. */
export const oldNames = (env: NodeJS.ProcessEnv): string | undefined => {
  const set = RENAMED.filter((name) => env[`MEDIA_${name}`] !== undefined);
  if (!set.length) return undefined;
  return [
    "These settings have a new name. Rename them in .env, or wherever they are set, and start again:",
    ...set.map((name) => `  MEDIA_${name} is now MANAGE_${name}`),
  ].join("\n");
};

/* v8 ignore start -- ends the command itself; what it says is tested on its own */
/** Ends a command that was started with an old name set, saying which. */
export const refuseOldNames = (): void => {
  const said = oldNames(process.env);
  if (said === undefined) return;
  console.error(said);
  process.exit(1);
};
/* v8 ignore stop */
