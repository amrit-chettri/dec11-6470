import { expect, test } from "bun:test";
import { nepalDayKey, nepalDayRange } from "./nepal-day";

test("Nepal midnight changes the collection date at 18:15 UTC", () => {
  expect(nepalDayKey(new Date("2026-11-24T18:14:59.999Z"))).toBe("2026-11-24");
  const now = new Date("2026-11-24T18:15:00.000Z");
  expect(nepalDayKey(now)).toBe("2026-11-25");
  expect(nepalDayRange(now, 1)).toEqual({ from: now, until: new Date("2026-11-25T18:15:00Z") });
  expect(nepalDayRange(now, 7).from).toEqual(new Date("2026-11-18T18:15:00Z"));
});
