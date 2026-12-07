import type { GoogleCalendarEvent } from "../src/lib/googleCalendar.js";

function validTimeZone(value: string): boolean {
  if (!value) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function validDate(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

export interface CalendarSource {
  label: string | null;
  url: string;
}

interface IcsProp {
  name: string;
  params: Record<string, string>;
  value: string;
}

interface ParsedDateTime {
  allDay: boolean;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  utc: boolean;
  timeZone: string | null;
}

interface RawEvent {
  uid: string;
  summary: string;
  description: string;
  location: string;
  url: string;
  status: string;
  dtstart: IcsProp | null;
  dtend: IcsProp | null;
  duration: string | null;
  rrule: string | null;
  exdates: IcsProp[];
  rdates: IcsProp[];
  recurrenceId: IcsProp | null;
}

interface Ymd {
  year: number;
  month: number;
  day: number;
}

interface ByDayRule {
  nth: number | null;
  weekday: number;
}

interface RRule {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  count: number | null;
  until: ParsedDateTime | null;
  byDay: ByDayRule[];
  byMonth: number[];
  byMonthDay: number[];
  wkst: number;
}

const DEFAULT_TIMEZONE = "America/New_York";
const MAX_FEED_BYTES = 5 * 1024 * 1024;
const MAX_RRULE_STEPS = 50_000;
const DAY_MS = 86_400_000;

const WEEKDAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

/** Common Windows & legacy TZID aliases emitted by Outlook / Strawberry / invites into Google Calendar. */
const TIMEZONE_ALIASES: Record<string, string> = {
  "eastern standard time": "America/New_York",
  "us eastern standard time": "America/New_York",
  "us/eastern": "America/New_York",
  "america/eastern": "America/New_York",
  est: "America/New_York",
  edt: "America/New_York",
  est5edt: "America/New_York",
  "central standard time": "America/Chicago",
  "us/central": "America/Chicago",
  cst6cdt: "America/Chicago",
  "mountain standard time": "America/Denver",
  "us/mountain": "America/Denver",
  mst7mdt: "America/Denver",
  "pacific standard time": "America/Los_Angeles",
  "us/pacific": "America/Los_Angeles",
  pst8pdt: "America/Los_Angeles",
  "gmt standard time": "Europe/London",
  gmt: "UTC",
  utc: "UTC",
  "etc/utc": "UTC",
  "etc/gmt": "UTC",
};

const MEETING_DOMAINS = [
  "zoom.us",
  "meet.google.com",
  "teams.microsoft.com",
  "strawberry.me",
  "webex.com",
  "whereby.com",
  "cal.com",
  "calendly.com",
  "around.co",
  "gather.town",
  "discord.gg",
];

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

export function normalizeTimeZone(
  raw: string | null | undefined,
  fallback: string = DEFAULT_TIMEZONE,
): string {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/^"|"$/g, "").replace(/^\//, "");
  if (!cleaned) return fallback;
  if (validTimeZone(cleaned)) return cleaned;
  const alias = TIMEZONE_ALIASES[cleaned.toLowerCase()];
  if (alias && validTimeZone(alias)) return alias;
  return fallback;
}

/**
 * Parses `GOOGLE_CALENDAR_ICS_URLS` (newline- or comma-separated).
 * Supports optional `Label=https://...` prefixes and normalizes `webcal://` to `https://`.
 */
export function parseCalendarSources(
  raw: string | undefined,
): CalendarSource[] {
  if (!raw || !raw.trim()) return [];
  const entries: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    // Split multiple URLs on one line only when a comma is followed by another URL or Label=URL.
    const parts = trimmed.split(
      /,\s*(?=(?:[^,=]+=\s*)?(?:https?|webcal):\/\/)/i,
    );
    for (const part of parts) {
      const piece = part.trim();
      if (piece) entries.push(piece);
    }
  }
  const sources: CalendarSource[] = [];
  for (const entry of entries) {
    let label: string | null = null;
    let urlRaw = entry;
    const match = entry.match(/^([^=]+?)\s*=\s*((?:https?|webcal):\/\/.+)$/i);
    if (match) {
      label = match[1].trim() || null;
      urlRaw = match[2].trim();
    }
    if (/^webcal:\/\//i.test(urlRaw)) {
      urlRaw = `https://${urlRaw.slice("webcal://".length)}`;
    }
    try {
      const parsed = new URL(urlRaw);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
      sources.push({ label, url: parsed.toString() });
    } catch {
      continue;
    }
  }
  return sources;
}

function unescapeIcsText(value: string): string {
  return value.replace(/\\([\\,;nN])/g, (_, ch: string) =>
    ch === "n" || ch === "N" ? "\n" : ch,
  );
}

function parseIcsLine(line: string): IcsProp | null {
  let inQuotes = false;
  let colonIndex = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ":" && !inQuotes) {
      colonIndex = i;
      break;
    }
  }
  if (colonIndex <= 0) return null;
  const head = line.slice(0, colonIndex);
  const value = line.slice(colonIndex + 1);

  const tokens: string[] = [];
  let start = 0;
  inQuotes = false;
  for (let i = 0; i < head.length; i++) {
    const ch = head[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ";" && !inQuotes) {
      tokens.push(head.slice(start, i));
      start = i + 1;
    }
  }
  tokens.push(head.slice(start));

  const name = tokens[0].trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (let i = 1; i < tokens.length; i++) {
    const eq = tokens[i].indexOf("=");
    if (eq <= 0) continue;
    const pName = tokens[i].slice(0, eq).trim().toUpperCase();
    const pValue = tokens[i]
      .slice(eq + 1)
      .trim()
      .replace(/^"|"$/g, "");
    params[pName] = pValue;
  }
  return { name, params, value };
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseYmdString(date: string): Ymd {
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

function compareYmd(a: Ymd, b: Ymd): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

function addDays(ymd: Ymd, delta: number): Ymd {
  const d = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day + delta));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function weekdayOf(ymd: Ymd): number {
  return new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day)).getUTCDay();
}

function parseIcsDateTimeValue(
  raw: string,
  params: Record<string, string>,
  calendarTimeZone: string,
): ParsedDateTime | null {
  const value = raw.trim();
  const dateOnly = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly || params.VALUE?.toUpperCase() === "DATE") {
    const m = dateOnly || value.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    return {
      allDay: true,
      year: Number(m[1]),
      month: Number(m[2]),
      day: Number(m[3]),
      hour: 0,
      minute: 0,
      second: 0,
      utc: false,
      timeZone: null,
    };
  }
  const dt = value.match(
    /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i,
  );
  if (!dt) return null;
  const isUtc = Boolean(dt[7]);
  const timeZone = isUtc
    ? "UTC"
    : normalizeTimeZone(params.TZID, calendarTimeZone);
  return {
    allDay: false,
    year: Number(dt[1]),
    month: Number(dt[2]),
    day: Number(dt[3]),
    hour: Number(dt[4]),
    minute: Number(dt[5]),
    second: Number(dt[6]),
    utc: isUtc,
    timeZone,
  };
}

/** Converts a wall-clock date/time in an IANA timeZone to UTC epoch ms, independent of host TZ. */
export function zonedWallToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): number {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  if (timeZone === "UTC") return wall;
  const formatter = getFormatter(timeZone);
  const wallAt = (instant: number) => {
    const parts = formatter.formatToParts(instant);
    const n = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((p) => p.type === type)?.value);
    return Date.UTC(
      n("year"),
      n("month") - 1,
      n("day"),
      n("hour"),
      n("minute"),
      n("second"),
    );
  };
  let instant = wall;
  for (let pass = 0; pass < 3; pass++) {
    const diff = wall - wallAt(instant);
    instant += diff;
    if (diff === 0) break;
  }
  // If a recurring event lands on a nonexistent spring-forward minute, nudge to the post-transition instant.
  if (wallAt(instant) !== wall) {
    const after = wallAt(instant + 3_600_000);
    if (after > wall) instant += wall - wallAt(instant);
  }
  return instant;
}

function parsedDateTimeToMs(dt: ParsedDateTime): number {
  if (dt.allDay) {
    return Date.UTC(dt.year, dt.month - 1, dt.day);
  }
  return zonedWallToUtcMs(
    dt.year,
    dt.month,
    dt.day,
    dt.hour,
    dt.minute,
    dt.second,
    dt.timeZone || "UTC",
  );
}

function parseDurationMs(value: string): number | null {
  const m = value
    .trim()
    .match(
      /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i,
    );
  if (!m) return null;
  const sign = m[1] === "-" ? -1 : 1;
  const weeks = Number(m[2] || 0);
  const days = Number(m[3] || 0);
  const hours = Number(m[4] || 0);
  const minutes = Number(m[5] || 0);
  const seconds = Number(m[6] || 0);
  return (
    sign *
    ((((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60 + seconds) *
    1000
  );
}

function parseRRule(raw: string, calendarTimeZone: string): RRule | null {
  const map: Record<string, string> = {};
  for (const part of raw.trim().split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    map[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).trim();
  }
  const freq = map.FREQ?.toUpperCase();
  if (
    freq !== "DAILY" &&
    freq !== "WEEKLY" &&
    freq !== "MONTHLY" &&
    freq !== "YEARLY"
  ) {
    return null;
  }
  const interval = Math.max(1, Number.parseInt(map.INTERVAL || "1", 10) || 1);
  const count = map.COUNT
    ? Math.max(1, Number.parseInt(map.COUNT, 10) || 0) || null
    : null;
  const until = map.UNTIL
    ? parseIcsDateTimeValue(map.UNTIL, {}, calendarTimeZone)
    : null;
  const byDay: ByDayRule[] = [];
  if (map.BYDAY) {
    for (const token of map.BYDAY.split(",")) {
      const m = token.trim().toUpperCase().match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/);
      if (!m) continue;
      byDay.push({
        nth: m[1] ? Number.parseInt(m[1], 10) : null,
        weekday: WEEKDAY_MAP[m[2]],
      });
    }
  }
  const byMonth = map.BYMONTH
    ? map.BYMONTH.split(",")
        .map((v) => Number.parseInt(v.trim(), 10))
        .filter((n) => n >= 1 && n <= 12)
    : [];
  const byMonthDay = map.BYMONTHDAY
    ? map.BYMONTHDAY.split(",")
        .map((v) => Number.parseInt(v.trim(), 10))
        .filter((n) => n !== 0 && n >= -31 && n <= 31)
    : [];
  const wkst = WEEKDAY_MAP[map.WKST?.toUpperCase() || "MO"] ?? 1;
  return { freq, interval, count, until, byDay, byMonth, byMonthDay, wkst };
}

function monthDaysForRule(
  year: number,
  month: number,
  byDay: ByDayRule[],
  byMonthDay: number[],
  fallbackDay: number,
): number[] {
  const total = daysInMonth(year, month);
  let days: number[] | null = null;

  if (byDay.length > 0) {
    const matched = new Set<number>();
    for (const rule of byDay) {
      const occurrences: number[] = [];
      for (let d = 1; d <= total; d++) {
        if (weekdayOf({ year, month, day: d }) === rule.weekday) {
          occurrences.push(d);
        }
      }
      if (rule.nth == null) {
        for (const d of occurrences) matched.add(d);
      } else if (rule.nth > 0) {
        const picked = occurrences[rule.nth - 1];
        if (picked != null) matched.add(picked);
      } else if (rule.nth < 0) {
        const picked = occurrences[occurrences.length + rule.nth];
        if (picked != null) matched.add(picked);
      }
    }
    days = [...matched].sort((a, b) => a - b);
  }

  if (byMonthDay.length > 0) {
    const md = new Set<number>();
    for (const raw of byMonthDay) {
      const resolved = raw > 0 ? raw : total + 1 + raw;
      if (resolved >= 1 && resolved <= total) md.add(resolved);
    }
    days = days
      ? days.filter((d) => md.has(d))
      : [...md].sort((a, b) => a - b);
  }

  if (!days) {
    days = fallbackDay <= total ? [fallbackDay] : [];
  }
  return days;
}

function expandRRuleDates(
  start: ParsedDateTime,
  rule: RRule,
  rangeStartYmd: Ymd,
  rangeEndYmd: Ymd,
): ParsedDateTime[] {
  const startYmd: Ymd = {
    year: start.year,
    month: start.month,
    day: start.day,
  };
  const untilMs = rule.until
    ? rule.until.allDay
      ? Date.UTC(rule.until.year, rule.until.month - 1, rule.until.day, 23, 59, 59, 999)
      : parsedDateTimeToMs(rule.until)
    : null;
  const untilYmd: Ymd | null = rule.until
    ? { year: rule.until.year, month: rule.until.month, day: rule.until.day }
    : null;
  const limitYmd =
    untilYmd && compareYmd(untilYmd, rangeEndYmd) < 0 ? untilYmd : rangeEndYmd;

  const makeInstance = (ymd: Ymd): ParsedDateTime => ({
    ...start,
    year: ymd.year,
    month: ymd.month,
    day: ymd.day,
  });

  const results: ParsedDateTime[] = [];
  const seen = new Set<string>();
  let totalGenerated = 0;

  const pushCandidate = (ymd: Ymd): boolean => {
    if (compareYmd(ymd, startYmd) < 0) return true;
    const key = formatYmd(ymd.year, ymd.month, ymd.day);
    if (seen.has(key)) return true;
    const instance = makeInstance(ymd);
    if (untilMs !== null) {
      const instMs = parsedDateTimeToMs(instance);
      if (instMs > untilMs) return false;
    }
    if (compareYmd(ymd, limitYmd) > 0) return false;
    seen.add(key);
    totalGenerated++;
    if (compareYmd(ymd, rangeStartYmd) >= 0) {
      results.push(instance);
    }
    if (rule.count !== null && totalGenerated >= rule.count) return false;
    return true;
  };

  // Per RFC 5545, DTSTART is always the first recurrence instance.
  if (!pushCandidate(startYmd)) return results;

  let steps = 0;
  if (rule.freq === "DAILY") {
    let cursor = addDays(startYmd, rule.interval);
    while (compareYmd(cursor, limitYmd) <= 0 && steps++ < MAX_RRULE_STEPS) {
      const monthOk =
        rule.byMonth.length === 0 || rule.byMonth.includes(cursor.month);
      const dayOk =
        rule.byMonthDay.length === 0 ||
        rule.byMonthDay.some((d) =>
          d > 0
            ? d === cursor.day
            : daysInMonth(cursor.year, cursor.month) + 1 + d === cursor.day,
        );
      const wdOk =
        rule.byDay.length === 0 ||
        rule.byDay.some((b) => b.weekday === weekdayOf(cursor));
      if (monthOk && dayOk && wdOk) {
        if (!pushCandidate(cursor)) break;
      }
      cursor = addDays(cursor, rule.interval);
    }
  } else if (rule.freq === "WEEKLY") {
    const startWd = weekdayOf(startYmd);
    const backToWkst = (startWd - rule.wkst + 7) % 7;
    let weekStart = addDays(startYmd, -backToWkst);
    const allowedWeekdays = new Set(
      rule.byDay.length > 0 ? rule.byDay.map((b) => b.weekday) : [startWd],
    );
    while (compareYmd(weekStart, limitYmd) <= 0 && steps++ < MAX_RRULE_STEPS) {
      let keepGoing = true;
      for (let offset = 0; offset < 7; offset++) {
        const candidate = addDays(weekStart, offset);
        if (compareYmd(candidate, startYmd) < 0) continue;
        if (!allowedWeekdays.has(weekdayOf(candidate))) continue;
        if (
          rule.byMonth.length > 0 &&
          !rule.byMonth.includes(candidate.month)
        ) {
          continue;
        }
        if (!pushCandidate(candidate)) {
          keepGoing = false;
          break;
        }
      }
      if (!keepGoing) break;
      weekStart = addDays(weekStart, 7 * rule.interval);
    }
  } else if (rule.freq === "MONTHLY") {
    let monthIndex = start.year * 12 + (start.month - 1);
    const limitMonthIndex = limitYmd.year * 12 + (limitYmd.month - 1);
    while (monthIndex <= limitMonthIndex && steps++ < MAX_RRULE_STEPS) {
      const year = Math.floor(monthIndex / 12);
      const month = (monthIndex % 12) + 1;
      if (rule.byMonth.length === 0 || rule.byMonth.includes(month)) {
        const days = monthDaysForRule(
          year,
          month,
          rule.byDay,
          rule.byMonthDay,
          start.day,
        );
        let keepGoing = true;
        for (const day of days) {
          if (!pushCandidate({ year, month, day })) {
            keepGoing = false;
            break;
          }
        }
        if (!keepGoing) break;
      }
      monthIndex += rule.interval;
    }
  } else if (rule.freq === "YEARLY") {
    let year = start.year;
    while (year <= limitYmd.year && steps++ < MAX_RRULE_STEPS) {
      const months =
        rule.byMonth.length > 0
          ? [...rule.byMonth].sort((a, b) => a - b)
          : rule.byDay.length > 0 && rule.byMonthDay.length === 0
            ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
            : [start.month];
      let keepGoing = true;
      for (const month of months) {
        const days = monthDaysForRule(
          year,
          month,
          rule.byDay,
          rule.byMonthDay,
          start.day,
        );
        for (const day of days) {
          if (!pushCandidate({ year, month, day })) {
            keepGoing = false;
            break;
          }
        }
        if (!keepGoing) break;
      }
      if (!keepGoing) break;
      year += rule.interval;
    }
  }

  return results;
}

function sanitizeHttpUrl(raw: string): string | null {
  const cleaned = raw.trim().replace(/[),.;>\]]+$/, "");
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractMeetingUrl(
  urlProp: string,
  location: string,
  description: string,
): string | undefined {
  const directUrl = urlProp ? sanitizeHttpUrl(urlProp) : null;
  if (directUrl) return directUrl;

  const findUrls = (text: string): string[] => {
    const matches = text.match(/https?:\/\/[^\s<>"']+/gi) || [];
    return matches
      .map(sanitizeHttpUrl)
      .filter((u): u is string => Boolean(u));
  };

  const isMeetingHost = (urlStr: string): boolean => {
    try {
      const host = new URL(urlStr).hostname.toLowerCase();
      return MEETING_DOMAINS.some(
        (domain) => host === domain || host.endsWith(`.${domain}`),
      );
    } catch {
      return false;
    }
  };

  const locationUrls = findUrls(location);
  const preferredLocation = locationUrls.find(isMeetingHost);
  if (preferredLocation) return preferredLocation;

  const descriptionUrls = findUrls(description);
  const preferredDescription = descriptionUrls.find(isMeetingHost);
  if (preferredDescription) return preferredDescription;

  if (locationUrls.length > 0) return locationUrls[0];
  return undefined;
}

function exclusionKeys(dt: ParsedDateTime): string[] {
  const dayKey = `day:${formatYmd(dt.year, dt.month, dt.day)}`;
  if (dt.allDay) return [dayKey];
  return [`ms:${parsedDateTimeToMs(dt)}`, dayKey];
}

function isExcluded(dt: ParsedDateTime, excluded: Set<string>): boolean {
  const dayKey = `day:${formatYmd(dt.year, dt.month, dt.day)}`;
  if (dt.allDay) return excluded.has(dayKey);
  return excluded.has(`ms:${parsedDateTimeToMs(dt)}`) || excluded.has(`allday:${dayKey}`);
}

function buildEventsForOccurrence(
  raw: RawEvent,
  occStart: ParsedDateTime,
  durationMs: number,
  allDaySpanDays: number,
  calendarName: string,
  sourceIndex: number,
  fromYmd: Ymd,
  toYmd: Ymd,
  windowStartMs: number,
  windowEndMs: number,
): GoogleCalendarEvent[] {
  const title = raw.summary.trim() || "(Untitled event)";
  const location = raw.location.trim() || undefined;
  const description = raw.description.trim() || undefined;
  const meetingUrl = extractMeetingUrl(raw.url, raw.location, raw.description);
  const uidPart = raw.uid || `${sourceIndex}-${title}`;

  if (occStart.allDay) {
    const span = Math.max(1, allDaySpanDays);
    const results: GoogleCalendarEvent[] = [];
    for (let offset = 0; offset < span; offset++) {
      const day = addDays(
        { year: occStart.year, month: occStart.month, day: occStart.day },
        offset,
      );
      if (compareYmd(day, fromYmd) < 0 || compareYmd(day, toYmd) > 0) continue;
      const dayStr = formatYmd(day.year, day.month, day.day);
      const nextDay = addDays(day, 1);
      const nextStr = formatYmd(nextDay.year, nextDay.month, nextDay.day);
      results.push({
        source: "google-calendar",
        id: `gcal:${sourceIndex}:${uidPart}:${dayStr}`,
        title,
        scheduledAt: `${dayStr}T00:00:00.000Z`,
        endsAt: `${nextStr}T00:00:00.000Z`,
        allDay: true,
        allDayDate: dayStr,
        calendarName,
        ...(location ? { location } : {}),
        ...(description ? { description } : {}),
        ...(meetingUrl ? { meetingUrl } : {}),
      });
    }
    return results;
  }

  const startMs = parsedDateTimeToMs(occStart);
  const endMs = startMs + Math.max(0, durationMs);
  const overlaps =
    endMs > startMs
      ? endMs > windowStartMs && startMs < windowEndMs
      : startMs >= windowStartMs && startMs < windowEndMs;
  if (!overlaps) return [];

  return [
    {
      source: "google-calendar",
      id: `gcal:${sourceIndex}:${uidPart}:${startMs}`,
      title,
      scheduledAt: new Date(startMs).toISOString(),
      endsAt: new Date(endMs).toISOString(),
      allDay: false,
      calendarName,
      ...(location ? { location } : {}),
      ...(description ? { description } : {}),
      ...(meetingUrl ? { meetingUrl } : {}),
    },
  ];
}

/**
 * Parses an RFC 5545 `.ics` string and expands all active events overlapping `[from, to]`.
 * Timed events include a 24-hour buffer on each side so viewer timezone shifts stay accurate.
 */
export function parseIcsEvents(
  icsText: string,
  from: string,
  to: string,
  options: { label?: string | null; sourceIndex?: number } = {},
): { calendarName: string; events: GoogleCalendarEvent[] } {
  if (!validDate(from) || !validDate(to)) {
    throw new Error("Invalid calendar date range.");
  }
  const unfolded = icsText
    .replace(/\r\n[ \t]/g, "")
    .replace(/\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  let calendarName = options.label?.trim() || "";
  let calendarTimeZone = DEFAULT_TIMEZONE;
  const stack: string[] = [];
  let current: RawEvent | null = null;
  const rawEvents: RawEvent[] = [];

  for (const line of lines) {
    if (!line) continue;
    const prop = parseIcsLine(line);
    if (!prop) continue;

    if (prop.name === "BEGIN") {
      const comp = prop.value.trim().toUpperCase();
      stack.push(comp);
      if (comp === "VEVENT") {
        current = {
          uid: "",
          summary: "",
          description: "",
          location: "",
          url: "",
          status: "",
          dtstart: null,
          dtend: null,
          duration: null,
          rrule: null,
          exdates: [],
          rdates: [],
          recurrenceId: null,
        };
      }
      continue;
    }

    if (prop.name === "END") {
      const comp = prop.value.trim().toUpperCase();
      if (comp === "VEVENT" && current) {
        rawEvents.push(current);
        current = null;
      }
      stack.pop();
      continue;
    }

    const parent = stack[stack.length - 1];
    if (parent === "VCALENDAR") {
      if (prop.name === "X-WR-CALNAME" && !calendarName) {
        calendarName = unescapeIcsText(prop.value).trim();
      } else if (prop.name === "X-WR-TIMEZONE") {
        calendarTimeZone = normalizeTimeZone(prop.value, DEFAULT_TIMEZONE);
      }
      continue;
    }

    // Ignore nested subcomponents like VALARM so their SUMMARY/DESCRIPTION/DURATION don't clobber VEVENT.
    if (parent !== "VEVENT" || !current) continue;

    switch (prop.name) {
      case "UID":
        current.uid = prop.value.trim();
        break;
      case "SUMMARY":
        current.summary = unescapeIcsText(prop.value);
        break;
      case "DESCRIPTION":
        current.description = unescapeIcsText(prop.value);
        break;
      case "LOCATION":
        current.location = unescapeIcsText(prop.value);
        break;
      case "URL":
        current.url = prop.value.trim();
        break;
      case "STATUS":
        current.status = prop.value.trim().toUpperCase();
        break;
      case "DTSTART":
        current.dtstart = prop;
        break;
      case "DTEND":
        current.dtend = prop;
        break;
      case "DURATION":
        current.duration = prop.value.trim();
        break;
      case "RRULE":
        current.rrule = prop.value.trim();
        break;
      case "EXDATE":
        current.exdates.push(prop);
        break;
      case "RDATE":
        current.rdates.push(prop);
        break;
      case "RECURRENCE-ID":
        current.recurrenceId = prop;
        break;
    }
  }

  const resolvedName = calendarName || "Google Calendar";
  const sourceIndex = options.sourceIndex ?? 0;
  const fromYmd = parseYmdString(from);
  const toYmd = parseYmdString(to);
  // Pad timed query bounds by 24h on each end so local viewer dates never clip near midnight UTC.
  const windowStartMs = Date.parse(`${from}T00:00:00.000Z`) - DAY_MS;
  const windowEndMs = Date.parse(`${to}T23:59:59.999Z`) + DAY_MS;
  const rruleLimitYmd = addDays(toYmd, 2);

  // Pass 1: gather RECURRENCE-ID overrides per UID so master recurrences suppress overridden slots.
  const overrideKeysByUid = new Map<string, Set<string>>();
  const overrides: RawEvent[] = [];
  const masters: RawEvent[] = [];

  for (const ev of rawEvents) {
    if (ev.recurrenceId && ev.uid) {
      const recDt = parseIcsDateTimeValue(
        ev.recurrenceId.value,
        ev.recurrenceId.params,
        calendarTimeZone,
      );
      if (recDt) {
        let set = overrideKeysByUid.get(ev.uid);
        if (!set) {
          set = new Set();
          overrideKeysByUid.set(ev.uid, set);
        }
        for (const k of exclusionKeys(recDt)) set.add(k);
        if (recDt.allDay) {
          set.add(`allday:day:${formatYmd(recDt.year, recDt.month, recDt.day)}`);
        }
      }
      overrides.push(ev);
    } else {
      masters.push(ev);
    }
  }

  const computeSpan = (
    ev: RawEvent,
    start: ParsedDateTime,
  ): { durationMs: number; allDaySpanDays: number } => {
    if (ev.dtend) {
      const end = parseIcsDateTimeValue(
        ev.dtend.value,
        ev.dtend.params,
        calendarTimeZone,
      );
      if (end) {
        if (start.allDay) {
          const days = Math.round(
            (Date.UTC(end.year, end.month - 1, end.day) -
              Date.UTC(start.year, start.month - 1, start.day)) /
              DAY_MS,
          );
          return {
            durationMs: Math.max(1, days) * DAY_MS,
            allDaySpanDays: Math.max(1, days),
          };
        }
        const diff = parsedDateTimeToMs(end) - parsedDateTimeToMs(start);
        return { durationMs: Math.max(0, diff), allDaySpanDays: 1 };
      }
    }
    if (ev.duration) {
      const dur = parseDurationMs(ev.duration);
      if (dur !== null && dur >= 0) {
        return {
          durationMs: dur,
          allDaySpanDays: start.allDay ? Math.max(1, Math.round(dur / DAY_MS)) : 1,
        };
      }
    }
    return start.allDay
      ? { durationMs: DAY_MS, allDaySpanDays: 1 }
      : { durationMs: 0, allDaySpanDays: 1 };
  };

  const events: GoogleCalendarEvent[] = [];

  // Emit non-cancelled overrides.
  for (const ov of overrides) {
    if (ov.status === "CANCELLED" || !ov.dtstart) continue;
    const start = parseIcsDateTimeValue(
      ov.dtstart.value,
      ov.dtstart.params,
      calendarTimeZone,
    );
    if (!start) continue;
    const { durationMs, allDaySpanDays } = computeSpan(ov, start);
    events.push(
      ...buildEventsForOccurrence(
        ov,
        start,
        durationMs,
        allDaySpanDays,
        resolvedName,
        sourceIndex,
        fromYmd,
        toYmd,
        windowStartMs,
        windowEndMs,
      ),
    );
  }

  // Emit master events (single or recurring).
  for (const ev of masters) {
    if (ev.status === "CANCELLED" || !ev.dtstart) continue;
    const start = parseIcsDateTimeValue(
      ev.dtstart.value,
      ev.dtstart.params,
      calendarTimeZone,
    );
    if (!start) continue;
    const { durationMs, allDaySpanDays } = computeSpan(ev, start);

    const excluded = new Set<string>(
      ev.uid ? (overrideKeysByUid.get(ev.uid) ?? []) : [],
    );
    for (const exProp of ev.exdates) {
      for (const token of exProp.value.split(",")) {
        const exDt = parseIcsDateTimeValue(
          token,
          exProp.params,
          calendarTimeZone,
        );
        if (!exDt) continue;
        for (const k of exclusionKeys(exDt)) excluded.add(k);
        if (exDt.allDay) {
          excluded.add(
            `allday:day:${formatYmd(exDt.year, exDt.month, exDt.day)}`,
          );
        }
      }
    }

    const occurrences: ParsedDateTime[] = [];
    if (ev.rrule) {
      const rule = parseRRule(ev.rrule, calendarTimeZone);
      if (rule) {
        const rangeStartYmd = addDays(fromYmd, -Math.max(2, allDaySpanDays));
        occurrences.push(
          ...expandRRuleDates(start, rule, rangeStartYmd, rruleLimitYmd),
        );
      } else {
        occurrences.push(start);
      }
    } else {
      occurrences.push(start);
    }

    for (const rProp of ev.rdates) {
      for (const token of rProp.value.split(",")) {
        const rDt = parseIcsDateTimeValue(
          token,
          rProp.params,
          calendarTimeZone,
        );
        if (rDt) occurrences.push(rDt);
      }
    }

    const seenStarts = new Set<string>();
    for (const occ of occurrences) {
      const dedupeKey = occ.allDay
        ? `day:${formatYmd(occ.year, occ.month, occ.day)}`
        : `ms:${parsedDateTimeToMs(occ)}`;
      if (seenStarts.has(dedupeKey)) continue;
      seenStarts.add(dedupeKey);
      if (isExcluded(occ, excluded)) continue;
      events.push(
        ...buildEventsForOccurrence(
          ev,
          occ,
          durationMs,
          allDaySpanDays,
          resolvedName,
          sourceIndex,
          fromYmd,
          toYmd,
          windowStartMs,
          windowEndMs,
        ),
      );
    }
  }

  events.sort(
    (a, b) =>
      Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt) ||
      a.id.localeCompare(b.id),
  );
  return { calendarName: resolvedName, events };
}

export interface FetchFeedsResult {
  connected: boolean;
  events: GoogleCalendarEvent[];
  warnings: string[];
  failedAll: boolean;
}

/**
 * Fetches and parses all configured private Google Calendar `.ics` feeds.
 * Never includes secret URLs in returned warnings or errors.
 */
export async function fetchGoogleCalendarFeeds(
  rawSources: string | undefined,
  from: string,
  to: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FetchFeedsResult> {
  const sources = parseCalendarSources(rawSources);
  if (sources.length === 0) {
    return { connected: false, events: [], warnings: [], failedAll: false };
  }

  const settled = await Promise.all(
    sources.map(async (source, index) => {
      const label = source.label || `Calendar ${index + 1}`;
      try {
        const response = await fetchImpl(source.url, {
          method: "GET",
          headers: { Accept: "text/calendar, text/plain" },
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) {
          return { ok: false as const, label };
        }
        const text = await response.text();
        if (text.length > MAX_FEED_BYTES || !text.includes("BEGIN:VCALENDAR")) {
          return { ok: false as const, label };
        }
        const parsed = parseIcsEvents(text, from, to, {
          label: source.label,
          sourceIndex: index,
        });
        return { ok: true as const, events: parsed.events };
      } catch {
        return { ok: false as const, label };
      }
    }),
  );

  const events: GoogleCalendarEvent[] = [];
  const warnings: string[] = [];
  let succeeded = 0;

  for (const item of settled) {
    if (item.ok) {
      succeeded++;
      events.push(...item.events);
    } else {
      warnings.push(`Could not refresh ${item.label}.`);
    }
  }

  events.sort(
    (a, b) =>
      Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt) ||
      a.id.localeCompare(b.id),
  );

  return {
    connected: true,
    events,
    warnings,
    failedAll: succeeded === 0,
  };
}
