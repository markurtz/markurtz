// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Capture times: a local wall-clock time (`2024-12-24 10:00:00`, with hundredths when the camera
 * kept them) and its zone (`-03:00`), as cameras, exiftool and the sheet spell them.
 *
 * @module
 */

/** A local time and what is known of its zone. */
export interface Stamp {
  /** `YYYY-MM-DD HH:MM:SS`, with `.ss` when known. */
  readonly local: string;
  readonly zone?: string;
}

const DATE =
  /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?\s*(Z|[+-]\d{2}:?\d{2})?$/;

/**
 * A zone as `±HH:MM`, from `Z`, `+0300` or `+03:00`; nothing if it isn't one. A true minus sign,
 * as the panel shows a zone, reads as a hyphen, so a zone copied from it can be pasted back.
 */
export const normalZone = (zone: string): string | undefined => {
  if (zone === "Z") return "+00:00";
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(zone.replace("\u2212", "-"));
  if (!m) return undefined;
  const [, sign, h, min] = m as unknown as [string, string, string, string];
  if (Number(h) > 14 || Number(min) > 59) return undefined;
  return `${sign}${h}:${min}`;
};

/** A time as exiftool or the sheet writes it; nothing for an empty or zero date. */
export const parseStamp = (text: string, sub?: string): Stamp | undefined => {
  const m = DATE.exec(text.trim());
  if (!m || m[1] === "0000") return undefined;
  const [, y, mo, d, h, mi, s, frac, zone] = m;
  const hundredths = (frac ?? sub)?.replace(/\D/g, "").padEnd(2, "0").slice(0, 2);
  const local = `${y}-${mo}-${d} ${h}:${mi}:${s}${hundredths ? `.${hundredths}` : ""}`;
  const z = zone ? normalZone(zone) : undefined;
  return z ? { local, zone: z } : { local };
};

/** Whether a `YYYY-MM-DD HH:MM:SS` time is one the calendar and the clock have. */
export const isReal = (local: string): boolean => {
  const [y, mo, d, h, mi, s] = (local.match(/\d+/g) ?? []).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const day = new Date(Date.UTC(2000, mo - 1, d));
  day.setUTCFullYear(y);
  return h < 24 && mi < 60 && s < 60 && day.getUTCMonth() === mo - 1 && day.getUTCDate() === d;
};

/** Minutes east of UTC for a `±HH:MM` zone. */
export const zoneMinutes = (zone: string): number => {
  const sign = zone.startsWith("-") ? -1 : 1;
  return sign * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6)));
};

/** Two digits. */
const pad = (n: number): string => String(n).padStart(2, "0");

/** A `±HH:MM` zone from minutes east of UTC. */
export const zoneOf = (minutes: number): string => {
  const a = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
};

/** Milliseconds since 1970 for a local time read as if it were UTC. */
export const wallMs = (local: string): number => {
  const [date = "", time = ""] = local.split(" ");
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi, s] = time.split(":").map(Number) as [number, number, number];
  return Date.UTC(y, mo - 1, d, h, mi, 0) + Math.round(s * 1000);
};

/** A local time from milliseconds read as UTC, keeping hundredths only when asked. */
export const wallText = (ms: number, hundredths: boolean): string => {
  const iso = new Date(ms).toISOString();
  const base = `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
  return hundredths ? `${base}.${iso.slice(20, 22)}` : base;
};

/** The instant of a local time in a zone, in ms. */
export const instant = (local: string, zone: string): number =>
  wallMs(local) - zoneMinutes(zone) * 60_000;

/** The local time of an instant in a zone. */
export const localAt = (ms: number, zone: string, hundredths: boolean): string =>
  wallText(ms + zoneMinutes(zone) * 60_000, hundredths);

/** Moves a local time by some milliseconds, keeping its hundredths if it had them. */
export const shiftLocal = (local: string, ms: number): string =>
  wallText(wallMs(local) + ms, local.includes("."));

/**
 * A shift such as `+1h02m`, `+2h 59m`, `+1h30`, `+1.5h`, `-30m`, `+45s` or `+01:02`, in ms;
 * nothing if it isn't one.
 */
export const parseShift = (text: string): number | undefined => {
  const t = text.trim().toLowerCase().replaceAll(/\s+/g, "");
  const sign = t.startsWith("-") || t.startsWith("\u2212") ? -1 : 1;
  const body = t.replace(/^[+\u2212-]/, "");
  const clock = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(body);
  if (clock) {
    const [, h, m, s] = clock;
    return sign * ((Number(h) * 60 + Number(m)) * 60 + Number(s ?? 0)) * 1000;
  }
  // Each unit may carry a fraction (`1.5h`); minutes after hours may leave off their `m` (`1h30`).
  const n = String.raw`(\d+(?:\.\d+)?)`;
  const units = new RegExp(`^(?:${n}d)?(?:${n}h)?(?:${n}m|(\\d{1,2})$)?(?:${n}s)?$`).exec(body);
  if (!units || body === "" || /^\d+$/.test(body)) return undefined;
  if (units[4] && !units[2]) return undefined;
  const [, d, h, m, bare, s] = units.map((u) => Number(u ?? 0));
  const ms = ((((d ?? 0) * 24 + (h ?? 0)) * 60 + (m ?? 0) + (bare ?? 0)) * 60 + (s ?? 0)) * 1000;
  return sign * Math.round(ms);
};

/** A shift for people: `+1h02m`. */
export const shiftText = (ms: number): string => {
  // Whole seconds first, so a rounded-up second carries into the minutes and hours.
  const a = Math.round(Math.abs(ms) / 1000);
  const h = Math.floor(a / 3600);
  const m = Math.floor((a % 3600) / 60);
  const s = a % 60;
  const parts = `${h ? `${h}h` : ""}${m ? `${String(m).padStart(h ? 2 : 1, "0")}m` : ""}${s ? `${s}s` : ""}`;
  return `${ms < 0 ? "-" : "+"}${parts || "0s"}`;
};

/** An IANA zone's offset reader, or nothing for an unknown name. */
const offsetReader = (name: string): ((ms: number) => number) | undefined => {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", { timeZone: name, timeZoneName: "longOffset" });
  } catch {
    return undefined;
  }
  return (ms) => {
    const part = format.formatToParts(ms).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
    return zoneMinutes(normalZone(part.replace("GMT", "") || "Z") ?? "+00:00");
  };
};

/**
 * The offset of an IANA zone at an instant, as `±HH:MM`; nothing for an unknown name. Where the
 * instant is known (a time with its zone, or a film's UTC time), this is the one to ask: a wall
 * time in the hour a fall-back repeats has two offsets.
 */
export const offsetAt = (name: string, ms: number): string | undefined => {
  const at = offsetReader(name);
  // No instant (a time that can't be read) has no offset: asking for one would throw.
  return at && Number.isFinite(ms) ? zoneOf(at(ms)) : undefined;
};

/** The offset of an IANA zone at a local time, as `±HH:MM`; nothing for an unknown name. */
export const offsetIn = (name: string, local: string): string | undefined => {
  const at = offsetReader(name);
  if (!at || !Number.isFinite(wallMs(local))) return undefined;
  // The offset at the wall time read as UTC, then once more at the instant that gives.
  const first = at(wallMs(local));
  return zoneOf(at(wallMs(local) - first * 60_000));
};

/** A zone flag's value, `±HH:MM` or an IANA name, as `±HH:MM` at a local time. */
export const zoneFor = (value: string, local: string): string | undefined =>
  normalZone(value) ?? offsetIn(value, local);

/** A zone flag's value, `±HH:MM` or an IANA name, as `±HH:MM` at an instant. */
export const zoneAt = (value: string, ms: number): string | undefined =>
  normalZone(value) ?? offsetAt(value, ms);

/** A local time as exiftool writes it: `YYYY:MM:DD HH:MM:SS`. */
export const exifDate = (local: string): string => local.slice(0, 19).replaceAll("-", ":");

/** The hundredths of a local time, if it has them. */
export const hundredthsOf = (local: string): string | undefined => local.split(".")[1];
