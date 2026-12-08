export const DAY_MS = 86_400_000;
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60_000;

export const nepalDayKey = (date: Date) =>
  new Date(date.getTime() + NEPAL_OFFSET_MS).toISOString().slice(0, 10);

/** Current Nepal Standard Time is UTC+05:45 year-round. */
export function nepalDayRange(now: Date, days: number) {
  const midnight = Date.parse(`${nepalDayKey(now)}T00:00:00+05:45`);
  return { from: new Date(midnight - (days - 1) * DAY_MS), until: new Date(midnight + DAY_MS) };
}
