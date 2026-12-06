"use strict";

/**
 * Time-awareness helpers shared by Automation Hub validation and Playwright runners.
 * Ensures past dates and already-passed showtimes / bus departure times are rejected or skipped.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Format a local Date into YYYY-MM-DD using local calendar fields (not UTC).
 * @param {Date} date
 * @returns {string}
 */
function toLocalDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Start of the local calendar day for a Date.
 * @param {Date} date
 * @returns {Date}
 */
function startOfLocalDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Parse a target date label ("Today", "Tomorrow", "Day After", or YYYY-MM-DD / date string).
 * @param {string | undefined | null} dateInput
 * @param {Date} [now]
 * @returns {{ valid: boolean, dateKey?: string, dayOffset?: number, isPastDate?: boolean, label?: string, reason?: string }}
 */
function parseTargetDate(dateInput, now = new Date()) {
  const raw = String(dateInput ?? "").trim();
  if (!raw) {
    return { valid: false, reason: "Missing date." };
  }

  const normalized = raw.toLowerCase();
  const todayStart = startOfLocalDay(now);

  if (normalized === "today") {
    return { valid: true, dateKey: toLocalDateKey(todayStart), dayOffset: 0, isPastDate: false, label: "Today" };
  }
  if (normalized === "tomorrow") {
    const target = new Date(todayStart.getTime() + DAY_MS);
    return { valid: true, dateKey: toLocalDateKey(target), dayOffset: 1, isPastDate: false, label: "Tomorrow" };
  }
  if (normalized === "day after" || normalized === "day after tomorrow") {
    const target = new Date(todayStart.getTime() + 2 * DAY_MS);
    return { valid: true, dateKey: toLocalDateKey(target), dayOffset: 2, isPastDate: false, label: "Day After" };
  }
  if (normalized === "yesterday") {
    const target = new Date(todayStart.getTime() - DAY_MS);
    return { valid: true, dateKey: toLocalDateKey(target), dayOffset: -1, isPastDate: true, label: "Yesterday" };
  }

  // ISO YYYY-MM-DD
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    const parsed = new Date(year, month, day);
    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month ||
      parsed.getDate() !== day
    ) {
      return { valid: false, reason: `Invalid calendar date: "${raw}".` };
    }
    const dayOffset = Math.round((parsed.getTime() - todayStart.getTime()) / DAY_MS);
    return {
      valid: true,
      dateKey: toLocalDateKey(parsed),
      dayOffset,
      isPastDate: dayOffset < 0,
      label: raw,
    };
  }

  // Fallback for general date strings
  const generic = new Date(raw);
  if (Number.isNaN(generic.getTime())) {
    return { valid: false, reason: `Unrecognized date format: "${raw}".` };
  }
  const targetStart = startOfLocalDay(generic);
  const dayOffset = Math.round((targetStart.getTime() - todayStart.getTime()) / DAY_MS);
  return {
    valid: true,
    dateKey: toLocalDateKey(targetStart),
    dayOffset,
    isPastDate: dayOffset < 0,
    label: raw,
  };
}

/**
 * Parse a time string such as "10:30 AM", "4:15 PM", "16:45", or "09:05" into minutes from midnight.
 * Returns null if no valid time is found.
 * @param {string | undefined | null} timeText
 * @returns {number | null}
 */
function parseTimeMinutes(timeText) {
  const text = String(timeText ?? "").trim();
  if (!text) return null;

  // Prefer 12-hour format with AM/PM if present
  const ampmMatch = text.match(/\b(1[0-2]|0?[1-9]):([0-5]\d)\s*(AM|PM)\b/i);
  if (ampmMatch) {
    let hours = Number(ampmMatch[1]);
    const minutes = Number(ampmMatch[2]);
    const meridiem = ampmMatch[3].toUpperCase();
    if (meridiem === "AM") {
      if (hours === 12) hours = 0;
    } else if (hours !== 12) {
      hours += 12;
    }
    return hours * 60 + minutes;
  }

  // Fallback to 24-hour HH:MM
  const h24Match = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (h24Match) {
    const hours = Number(h24Match[1]);
    const minutes = Number(h24Match[2]);
    return hours * 60 + minutes;
  }

  return null;
}

/**
 * Determine whether an event (movie showtime or bus departure) is still upcoming.
 * @param {string | undefined | null} timeText
 * @param {string | undefined | null} dateInput
 * @param {Date} [now]
 * @param {number} [minLeadMinutes]
 * @returns {{ upcoming: boolean, reason: string, minutesFromMidnight: number | null }}
 */
function isEventTimeUpcoming(timeText, dateInput, now = new Date(), minLeadMinutes = 5) {
  const dateInfo = parseTargetDate(dateInput, now);
  if (!dateInfo.valid) {
    return { upcoming: false, reason: "invalid-date", minutesFromMidnight: null };
  }
  if (dateInfo.isPastDate) {
    return { upcoming: false, reason: "past-date", minutesFromMidnight: null };
  }

  const eventMinutes = parseTimeMinutes(timeText);
  if (eventMinutes === null) {
    return { upcoming: false, reason: "unparseable-time", minutesFromMidnight: null };
  }

  if (dateInfo.dayOffset > 0) {
    return { upcoming: true, reason: "future-date", minutesFromMidnight: eventMinutes };
  }

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (eventMinutes <= nowMinutes + minLeadMinutes) {
    return { upcoming: false, reason: "past-time", minutesFromMidnight: eventMinutes };
  }

  return { upcoming: true, reason: "future-time", minutesFromMidnight: eventMinutes };
}

/**
 * Given an array of time labels, return the index of the earliest upcoming event, or -1 if none.
 * @param {Array<string | null | undefined>} timeLabels
 * @param {string | undefined | null} dateInput
 * @param {Date} [now]
 * @param {number} [minLeadMinutes]
 * @returns {number}
 */
function findFirstUpcomingIndex(timeLabels, dateInput, now = new Date(), minLeadMinutes = 5) {
  let bestIdx = -1;
  let bestMinutes = Infinity;

  for (let i = 0; i < timeLabels.length; i++) {
    const check = isEventTimeUpcoming(timeLabels[i], dateInput, now, minLeadMinutes);
    if (check.upcoming && check.minutesFromMidnight !== null && check.minutesFromMidnight < bestMinutes) {
      bestMinutes = check.minutesFromMidnight;
      bestIdx = i;
    }
  }

  return bestIdx;
}

module.exports = {
  parseTargetDate,
  parseTimeMinutes,
  isEventTimeUpcoming,
  findFirstUpcomingIndex,
  toLocalDateKey,
};
