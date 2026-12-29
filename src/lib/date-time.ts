/**
 * Dates and times as the app writes them everywhere (design review 2026-12-30): day first, New
 * Zealand style, whatever language the browser is set to, in the computer's own time zone. The
 * admin pages say New Zealand time and keep their own formats for it.
 */
const DATE_TIME = new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const TIME = new Intl.DateTimeFormat("en-NZ", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

/** "30 Dec 2026, 14:05"; "" when it is not a date. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : DATE_TIME.format(date);
}

/** "14:05:09" */
export function formatTime(ms: number): string {
  return TIME.format(new Date(ms));
}
