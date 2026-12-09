// ─── User timezone (single source of truth) ────────────────────────────────
// getUserTimeZone() reads from the app settings store (localStorage).
// The default is 'America/Los_Angeles', set in settings.ts DEFAULTS.
// Do not hardcode a timezone anywhere else — call getUserTimeZone() instead.

import { getSettings } from './settings';

export function getUserTimeZone(): string {
  const s = getSettings();
  if (s.automaticTimeAndTimeZone) {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
  return s.timezone;
}

function zonedParts(
  d: Date,
  timeZone: string,
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(d);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get('year'), month: get('month'), day: get('day'),
    hour: get('hour') % 24, minute: get('minute'), second: get('second'),
  };
}

/** Wall-clock parts of `d` (default: now) in `userTimeZone`. */
export function getZonedParts(d: Date = new Date(), userTimeZone: string = getUserTimeZone()) {
  return zonedParts(d, userTimeZone);
}

/** YYYY-MM-DD key for "today" in userTimeZone. */
export function getTodayKeyInUserTimeZone(userTimeZone: string = getUserTimeZone()): string {
  return getDateKeyInUserTimeZone(new Date(), userTimeZone);
}

/** YYYY-MM-DD key for any Date/ISO string, evaluated in userTimeZone. */
export function getDateKeyInUserTimeZone(
  dateOrIso: Date | string,
  userTimeZone: string = getUserTimeZone(),
): string {
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  const p = zonedParts(d, userTimeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * True if `dateOrIso` falls on the same calendar day as `dateKey`
 * (a YYYY-MM-DD string, e.g. from getDateKeyInUserTimeZone), in userTimeZone.
 */
export function isSameUserDay(
  dateOrIso: Date | string,
  dateKey: string,
  userTimeZone: string = getUserTimeZone(),
): boolean {
  return getDateKeyInUserTimeZone(dateOrIso, userTimeZone) === dateKey;
}

/** e.g. "5:00 PM" for a Date/ISO instant, rendered in userTimeZone. */
export function formatTimeInUserTimeZone(
  dateOrIso: Date | string,
  userTimeZone: string = getUserTimeZone(),
): string {
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  const p = zonedParts(d, userTimeZone);
  const h12 = p.hour % 12 || 12;
  const mm = String(p.minute).padStart(2, '0');
  return `${h12}:${mm} ${p.hour < 12 ? 'AM' : 'PM'}`;
}

/** e.g. "Jul 9" for a Date/ISO instant, rendered in userTimeZone. */
export function formatDateInUserTimeZone(
  dateOrIso: Date | string,
  userTimeZone: string = getUserTimeZone(),
): string {
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  const p = zonedParts(d, userTimeZone);
  const local = new Date(p.year, p.month - 1, p.day);
  return local.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** e.g. "Thu, Jul 9" for a Date/ISO instant, rendered in userTimeZone. */
export function formatWeekdayDateInUserTimeZone(
  dateOrIso: Date | string,
  userTimeZone: string = getUserTimeZone(),
): string {
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  const p = zonedParts(d, userTimeZone);
  const local = new Date(p.year, p.month - 1, p.day);
  return local.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

/**
 * Converts a stored UTC instant (Date/ISO) into the `datetime-local` input
 * value string representing that instant's wall-clock time in userTimeZone.
 * Format: YYYY-MM-DDTHH:mm
 */
export function toDatetimeLocalInUserTimeZone(
  dateOrIso: Date | string,
  userTimeZone: string = getUserTimeZone(),
): string {
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  const p = zonedParts(d, userTimeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * Converts a `datetime-local` input value (wall-clock time in userTimeZone)
 * into a real UTC instant, returned as an ISO string suitable for the API.
 *
 * Implementation note: Intl doesn't offer a wall-clock -> UTC converter
 * directly, so we compute the timezone's UTC offset at the target instant by
 * comparing how the zone renders a UTC-interpreted guess, then correct once.
 */
export function fromDatetimeLocalInUserTimeZone(
  localValue: string,
  userTimeZone: string = getUserTimeZone(),
): string | null {
  if (!localValue) return null;
  const [datePart, timePart] = localValue.split('T');
  if (!datePart || !timePart) return null;
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);

  // First guess: treat the wall-clock values as if they were UTC.
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  const guessParts = zonedParts(guess, userTimeZone);
  const guessAsUtc = Date.UTC(
    guessParts.year, guessParts.month - 1, guessParts.day,
    guessParts.hour, guessParts.minute, guessParts.second,
  );
  // Offset between our guess and what that guess actually renders as in the zone.
  const diffMs = guess.getTime() - guessAsUtc;
  const corrected = new Date(guess.getTime() + diffMs);
  return corrected.toISOString();
}

/** Minutes after midnight (0-1439) for a Date/ISO instant, in userTimeZone. */
export function getMinutesAfterMidnightInUserTimeZone(
  dateOrIso: Date | string,
  userTimeZone: string = getUserTimeZone(),
): number {
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  const p = zonedParts(d, userTimeZone);
  return p.hour * 60 + p.minute;
}
