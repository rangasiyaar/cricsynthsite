// Working-hours arithmetic for ticket deadlines. All times are India Standard Time (UTC+5:30, no daylight saving).

export interface BusinessHours {
  /** "09:30" style, IST. */
  start: string;
  end: string;
  /** Working weekdays, 0 = Sunday … 6 = Saturday. */
  days: number[];
}

export const DEFAULT_HOURS: BusinessHours = { start: "09:30", end: "18:30", days: [1, 2, 3, 4, 5] };

const IST = 330 * 60_000;
const MIN = 60_000;
const DAY = 86_400_000;

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** Milliseconds since the epoch, shifted so UTC getters read IST wall-clock time. */
const shift = (ms: number) => ms + IST;
const unshift = (ms: number) => ms - IST;
const dateKey = (shifted: number) => new Date(shifted).toISOString().slice(0, 10);

function isWorkday(shifted: number, h: BusinessHours, holidays: Set<string>): boolean {
  const d = new Date(shifted);
  return h.days.includes(d.getUTCDay()) && !holidays.has(dateKey(shifted));
}

/** Validates hours; returns an error message or null. */
export function hoursError(h: BusinessHours): string | null {
  if (!/^\d{2}:\d{2}$/.test(h.start) || !/^\d{2}:\d{2}$/.test(h.end)) return "Use times like 09:30";
  if (toMin(h.end) - toMin(h.start) < 60) return "The working day must be at least an hour long";
  if (!h.days.length) return "Pick at least one working day";
  return null;
}

/**
 * Adds working minutes to a timestamp. Time outside working hours, on non-working days and on holidays
 * doesn't count. A start outside hours begins counting at the next opening.
 */
export function addBusinessMinutes(iso: string, minutes: number, h: BusinessHours, holidayDates: string[]): string {
  const holidays = new Set(holidayDates);
  const open = toMin(h.start), close = toMin(h.end);
  let t = shift(new Date(iso).getTime());
  let left = Math.max(0, minutes);
  // 400 days is far beyond any target; guards against a calendar with no working days.
  for (let guard = 0; guard < 400; guard++) {
    const dayStart = Math.floor(t / DAY) * DAY;
    const openAt = dayStart + open * MIN, closeAt = dayStart + close * MIN;
    if (!isWorkday(t, h, holidays) || t >= closeAt) {
      t = dayStart + DAY + open * MIN;
      continue;
    }
    if (t < openAt) t = openAt;
    const avail = (closeAt - t) / MIN;
    if (left <= avail) return new Date(unshift(t + left * MIN)).toISOString();
    left -= avail;
    t = dayStart + DAY + open * MIN;
  }
  return new Date(unshift(t)).toISOString();
}

/** Working minutes between two timestamps (0 if b is before a). */
export function businessMinutesBetween(aIso: string, bIso: string, h: BusinessHours, holidayDates: string[]): number {
  const holidays = new Set(holidayDates);
  const open = toMin(h.start), close = toMin(h.end);
  let t = shift(new Date(aIso).getTime());
  const end = shift(new Date(bIso).getTime());
  let total = 0;
  for (let guard = 0; t < end && guard < 4000; guard++) {
    const dayStart = Math.floor(t / DAY) * DAY;
    if (isWorkday(t, h, holidays)) {
      const from = Math.max(t, dayStart + open * MIN);
      const to = Math.min(end, dayStart + close * MIN);
      if (to > from) total += (to - from) / MIN;
    }
    t = dayStart + DAY;
  }
  return Math.round(total);
}

/** True when the moment falls inside working hours. */
export function isOpenNow(iso: string, h: BusinessHours, holidayDates: string[]): boolean {
  const t = shift(new Date(iso).getTime());
  const dayStart = Math.floor(t / DAY) * DAY;
  return isWorkday(t, h, new Set(holidayDates)) && t >= dayStart + toMin(h.start) * MIN && t < dayStart + toMin(h.end) * MIN;
}

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function hoursLabel(h: BusinessHours): string {
  const days = [...h.days].sort();
  const run = days.length > 2 && days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  const dayText = run ? `${DAY_NAMES[days[0]]} to ${DAY_NAMES[days[days.length - 1]]}` : days.map((d) => DAY_NAMES[d]).join(", ");
  return `${dayText}, ${h.start} to ${h.end} IST`;
}
