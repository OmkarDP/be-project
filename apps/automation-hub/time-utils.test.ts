import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const {
  parseTargetDate,
  parseTimeMinutes,
  isEventTimeUpcoming,
  findFirstUpcomingIndex,
} = require("../../playwright/runners/time-utils.cjs") as {
  parseTargetDate: (
    dateInput: string | undefined | null,
    now?: Date
  ) => { valid: boolean; dateKey?: string; dayOffset?: number; isPastDate?: boolean };
  parseTimeMinutes: (timeText: string | undefined | null) => number | null;
  isEventTimeUpcoming: (
    timeText: string | undefined | null,
    dateInput: string | undefined | null,
    now?: Date,
    minLeadMinutes?: number
  ) => { upcoming: boolean; reason: string; minutesFromMidnight: number | null };
  findFirstUpcomingIndex: (
    timeLabels: Array<string | null | undefined>,
    dateInput: string | undefined | null,
    now?: Date,
    minLeadMinutes?: number
  ) => number;
};

const fixedNow = new Date(2026, 11, 6, 16, 34, 0); // 2026-12-06 16:34 local time

describe("time-utils", () => {
  it("parses relative and ISO dates accurately", () => {
    expect(parseTargetDate("Today", fixedNow)).toMatchObject({
      valid: true,
      dateKey: "2026-12-06",
      dayOffset: 0,
      isPastDate: false,
    });
    expect(parseTargetDate("Tomorrow", fixedNow)).toMatchObject({
      valid: true,
      dateKey: "2026-12-07",
      dayOffset: 1,
      isPastDate: false,
    });
    expect(parseTargetDate("Day After", fixedNow)).toMatchObject({
      valid: true,
      dateKey: "2026-12-08",
      dayOffset: 2,
      isPastDate: false,
    });
    expect(parseTargetDate("Yesterday", fixedNow)).toMatchObject({
      valid: true,
      dayOffset: -1,
      isPastDate: true,
    });
    expect(parseTargetDate("2026-12-05", fixedNow)).toMatchObject({
      valid: true,
      isPastDate: true,
    });
    expect(parseTargetDate("2026-02-30", fixedNow).valid).toBe(false);
  });

  it("parses 12-hour and 24-hour time formats", () => {
    expect(parseTimeMinutes("12:30 AM")).toBe(30);
    expect(parseTimeMinutes("12:00 PM")).toBe(720);
    expect(parseTimeMinutes("04:45 PM")).toBe(16 * 60 + 45);
    expect(parseTimeMinutes("16:35")).toBe(16 * 60 + 35);
    expect(parseTimeMinutes("Sold out")).toBeNull();
  });

  it("rejects past and within-buffer events on Today while allowing future ones", () => {
    expect(isEventTimeUpcoming("10:30 AM", "Today", fixedNow, 5)).toMatchObject({
      upcoming: false,
      reason: "past-time",
    });
    expect(isEventTimeUpcoming("16:34", "Today", fixedNow, 5)).toMatchObject({
      upcoming: false,
      reason: "past-time",
    });
    expect(isEventTimeUpcoming("16:38", "Today", fixedNow, 5)).toMatchObject({
      upcoming: false,
      reason: "past-time",
    });
    expect(isEventTimeUpcoming("05:15 PM", "Today", fixedNow, 5)).toMatchObject({
      upcoming: true,
      reason: "future-time",
    });
    expect(isEventTimeUpcoming("09:00 AM", "Tomorrow", fixedNow, 5)).toMatchObject({
      upcoming: true,
      reason: "future-date",
    });
    expect(isEventTimeUpcoming("09:00 AM", "Yesterday", fixedNow, 5)).toMatchObject({
      upcoming: false,
      reason: "past-date",
    });
  });

  it("selects the earliest upcoming event and skips passed ones", () => {
    const idx = findFirstUpcomingIndex(
      ["10:00 AM", "01:30 PM", "04:15 PM", "07:45 PM", "06:15 PM"],
      "Today",
      fixedNow,
      5
    );
    expect(idx).toBe(4); // 06:15 PM is earliest upcoming after 16:34

    expect(
      findFirstUpcomingIndex(["09:00 AM", "01:00 PM", "04:00 PM"], "Today", fixedNow, 5)
    ).toBe(-1);
  });
});
