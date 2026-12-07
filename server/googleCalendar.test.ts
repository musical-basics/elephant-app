import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { GET } from "../api/google-calendar";
import {
  extractMeetingUrl,
  fetchGoogleCalendarFeeds,
  parseCalendarSources,
  parseIcsEvents,
} from "./googleCalendar";

const owner = "10000000-0000-4000-8000-000000000001";
const localKey = "b".repeat(43);
const endpoint =
  "https://elephant.test/api/google-calendar?from=2026-12-01&to=2026-12-31";

function toEastern(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://elephant-auth.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubEnv("PIANO_STUDIO_OWNER_ID", owner);
  vi.stubEnv(
    "PIANO_STUDIO_LOCAL_KEY_HASH",
    createHash("sha256").update(localKey).digest("hex"),
  );
  vi.stubEnv("GOOGLE_CALENDAR_ICS_URLS", "");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("parseCalendarSources", () => {
  it("parses single, comma-separated, newline-separated, labeled, and webcal URLs", () => {
    const sources = parseCalendarSources(`
      # Primary calendar
      Personal=https://calendar.google.com/calendar/ical/abc/private-111/basic.ics
      Work=webcal://calendar.google.com/calendar/ical/def/private-222/basic.ics, https://calendar.google.com/calendar/ical/ghi/private-333/basic.ics
      file:///etc/passwd
      not-a-url
    `);
    expect(sources).toEqual([
      {
        label: "Personal",
        url: "https://calendar.google.com/calendar/ical/abc/private-111/basic.ics",
      },
      {
        label: "Work",
        url: "https://calendar.google.com/calendar/ical/def/private-222/basic.ics",
      },
      {
        label: null,
        url: "https://calendar.google.com/calendar/ical/ghi/private-333/basic.ics",
      },
    ]);
  });

  it("returns empty array when unset or blank", () => {
    expect(parseCalendarSources(undefined)).toEqual([]);
    expect(parseCalendarSources("   \n  ")).toEqual([]);
  });
});

describe("parseIcsEvents", () => {
  it("parses single timed events with TZID, UTC Z, Windows TZID, folded lines, VALARM isolation, and meeting links", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "X-WR-CALNAME:Lionel Primary",
      "X-WR-TIMEZONE:America/New_York",
      "BEGIN:VEVENT",
      "UID:single-1",
      "DTSTART;TZID=America/New_York:20261207T170000",
      "DTEND;TZID=America/New_York:20261207T174500",
      "SUMMARY:Strawberry coaching\\, with John B.",
      "LOCATION:Online",
      "DESCRIPTION:Join video room: https://app.strawberry.me/room/abc",
      " 123\\nBring weekly goals\\; notes\\\\recap.",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "SUMMARY:Alarm summary should not overwrite",
      "DESCRIPTION:Alarm description should not overwrite",
      "DURATION:PT15M",
      "TRIGGER:-PT10M",
      "END:VALARM",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:utc-2",
      "DTSTART:20261208T193000Z",
      "DURATION:PT30M",
      "SUMMARY:UTC Sync",
      "LOCATION:https://zoom.us/j/999888777",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:win-tz-3",
      'DTSTART;TZID="Eastern Standard Time":20261209T100000',
      'DTEND;TZID="Eastern Standard Time":20261209T110000',
      "SUMMARY:Windows TZID Event",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const { calendarName, events } = parseIcsEvents(
      ics,
      "2026-12-01",
      "2026-12-31",
    );
    expect(calendarName).toBe("Lionel Primary");
    expect(events).toHaveLength(3);

    expect(events[0]).toMatchObject({
      source: "google-calendar",
      title: "Strawberry coaching, with John B.",
      allDay: false,
      calendarName: "Lionel Primary",
      location: "Online",
      meetingUrl: "https://app.strawberry.me/room/abc123",
    });
    expect(toEastern(events[0].scheduledAt)).toBe("12/07/2026, 05:00 PM");
    expect(toEastern(events[0].endsAt)).toBe("12/07/2026, 05:45 PM");
    expect(events[0].description).toContain("Bring weekly goals; notes\\recap.");

    expect(events[1]).toMatchObject({
      title: "UTC Sync",
      scheduledAt: "2026-12-08T19:30:00.000Z",
      endsAt: "2026-12-08T20:00:00.000Z",
      meetingUrl: "https://zoom.us/j/999888777",
    });
    expect(toEastern(events[1].scheduledAt)).toBe("12/08/2026, 02:30 PM");

    expect(events[2]).toMatchObject({ title: "Windows TZID Event" });
    expect(toEastern(events[2].scheduledAt)).toBe("12/09/2026, 10:00 AM");
  });

  it("parses single-day and multi-day all-day VALUE=DATE events without timezone shifts", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:holiday-1",
      "DTSTART;VALUE=DATE:20261225",
      "DTEND;VALUE=DATE:20261226",
      "SUMMARY:Christmas Day",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:trip-2",
      "DTSTART;VALUE=DATE:20261228",
      "DTEND;VALUE=DATE:20261230",
      "SUMMARY:Winter Trip",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");

    const { events } = parseIcsEvents(ics, "2026-12-01", "2026-12-31");
    expect(events.map((e) => [e.title, e.allDay, e.allDayDate])).toEqual([
      ["Christmas Day", true, "2026-12-25"],
      ["Winter Trip", true, "2026-12-28"],
      ["Winter Trip", true, "2026-12-29"],
    ]);
  });

  it("expands biweekly Strawberry coaching (every other Thursday 2 PM ET) with Dec 7 5 PM ET RECURRENCE-ID reschedule", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "X-WR-TIMEZONE:America/New_York",
      "BEGIN:VEVENT",
      "UID:strawberry-series",
      "DTSTART;TZID=America/New_York:20261126T140000",
      "DTEND;TZID=America/New_York:20261126T144500",
      "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TH",
      "SUMMARY:Strawberry coaching with John B.",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:strawberry-series",
      "RECURRENCE-ID;TZID=America/New_York:20261210T140000",
      "DTSTART;TZID=America/New_York:20261207T170000",
      "DTEND;TZID=America/New_York:20261207T174500",
      "SUMMARY:Strawberry coaching with John B. (Rescheduled)",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");

    const { events } = parseIcsEvents(ics, "2026-12-01", "2026-12-31");
    expect(
      events.map((e) => [e.title, toEastern(e.scheduledAt)]),
    ).toEqual([
      [
        "Strawberry coaching with John B. (Rescheduled)",
        "12/07/2026, 05:00 PM",
      ],
      ["Strawberry coaching with John B.", "12/24/2026, 02:00 PM"],
    ]);
  });

  it("respects EXDATE, RECURRENCE-ID STATUS:CANCELLED, and standalone STATUS:CANCELLED", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:weekly-standup",
      "DTSTART;TZID=America/New_York:20261201T090000",
      "DTEND;TZID=America/New_York:20261201T093000",
      "RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=5",
      "EXDATE;TZID=America/New_York:20261208T090000",
      "SUMMARY:Tuesday Sync",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:weekly-standup",
      "RECURRENCE-ID;TZID=America/New_York:20261215T090000",
      "DTSTART;TZID=America/New_York:20261215T090000",
      "STATUS:CANCELLED",
      "SUMMARY:Tuesday Sync",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:cancelled-single",
      "DTSTART;TZID=America/New_York:20261210T110000",
      "STATUS:CANCELLED",
      "SUMMARY:Cancelled Call",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");

    const { events } = parseIcsEvents(ics, "2026-12-01", "2026-12-31");
    // Dec 1, (Dec 8 EXDATE), (Dec 15 CANCELLED override), Dec 22, Dec 29
    expect(events.map((e) => toEastern(e.scheduledAt))).toEqual([
      "12/01/2026, 09:00 AM",
      "12/22/2026, 09:00 AM",
      "12/29/2026, 09:00 AM",
    ]);
  });

  it("supports monthly ordinal BYDAY, UNTIL, and preserves local wall-clock time across DST fall-back", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:dst-weekly",
      "DTSTART;TZID=America/New_York:20261029T140000",
      "DTEND;TZID=America/New_York:20261029T150000",
      "RRULE:FREQ=WEEKLY;BYDAY=TH;UNTIL=20261113T235959Z",
      "SUMMARY:DST Check",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:monthly-ord",
      "DTSTART;TZID=America/New_York:20261013T100000",
      "DTEND;TZID=America/New_York:20261013T110000",
      "RRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=3",
      "SUMMARY:2nd Tuesday Review",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");

    const { events } = parseIcsEvents(ics, "2026-10-25", "2026-12-15");
    const dst = events.filter((e) => e.title === "DST Check");
    // Oct 29 (EDT = UTC-4 -> 18:00Z), Nov 5 (EST = UTC-5 -> 19:00Z), Nov 12 (EST = 19:00Z)
    expect(dst.map((e) => e.scheduledAt)).toEqual([
      "2026-10-29T18:00:00.000Z",
      "2026-11-05T19:00:00.000Z",
      "2026-11-12T19:00:00.000Z",
    ]);
    expect(dst.map((e) => toEastern(e.scheduledAt))).toEqual([
      "10/29/2026, 02:00 PM",
      "11/05/2026, 02:00 PM",
      "11/12/2026, 02:00 PM",
    ]);

    const monthly = events.filter((e) => e.title === "2nd Tuesday Review");
    expect(monthly.map((e) => toEastern(e.scheduledAt))).toEqual([
      "11/10/2026, 10:00 AM",
      "12/08/2026, 10:00 AM",
    ]);
  });

  it("extracts safe meeting URLs and rejects unsafe schemes", () => {
    expect(
      extractMeetingUrl("", "Office", "Meet here: https://meet.google.com/abc-defg-hij."),
    ).toBe("https://meet.google.com/abc-defg-hij");
    expect(
      extractMeetingUrl("javascript:alert(1)", "", "No links"),
    ).toBeUndefined();
  });
});

describe("private Google Calendar API endpoint", () => {
  const sampleIcs = [
    "BEGIN:VCALENDAR",
    "X-WR-CALNAME:Primary",
    "BEGIN:VEVENT",
    "UID:ev-1",
    "DTSTART;TZID=America/New_York:20261207T170000",
    "DTEND;TZID=America/New_York:20261207T174500",
    "SUMMARY:Strawberry coaching with John",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");

  it("rejects unauthenticated requests before touching any external feed", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = await GET(new Request(endpoint));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects invalid or oversized date ranges", async () => {
    const res = await GET(
      new Request(
        "https://elephant.test/api/google-calendar?from=2026-01-01&to=2026-06-01",
        { headers: { "X-Piano-Key": localKey } },
      ),
    );
    expect(res.status).toBe(400);
  });

  it("gracefully returns connected: false and empty events when GOOGLE_CALENDAR_ICS_URLS is unset", async () => {
    vi.stubEnv("GOOGLE_CALENDAR_ICS_URLS", "");
    const res = await GET(
      new Request(endpoint, { headers: { "X-Piano-Key": localKey } }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      connected: false,
      events: [],
    });
  });

  it("serves parsed events with a private local calendar key without requiring Supabase auth config", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("PIANO_STUDIO_OWNER_ID", "");
    vi.stubEnv(
      "GOOGLE_CALENDAR_ICS_URLS",
      "Personal=https://calendar.google.com/calendar/ical/secret-token-xyz/basic.ics",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(sampleIcs, { status: 200 })),
    );

    const res = await GET(
      new Request(endpoint, { headers: { "X-Piano-Key": localKey } }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      connected: true,
      events: [
        {
          title: "Strawberry coaching with John",
          calendarName: "Personal",
        },
      ],
    });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("degrades gracefully on partial failure without ever leaking secret feed URLs", async () => {
    const secretA =
      "https://calendar.google.com/calendar/ical/secret-aaa/basic.ics";
    const secretB =
      "https://calendar.google.com/calendar/ical/secret-bbb/basic.ics";
    const result = await fetchGoogleCalendarFeeds(
      `Personal=${secretA}, Work=${secretB}`,
      "2026-12-01",
      "2026-12-31",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === secretA) {
          return new Response(sampleIcs, { status: 200 });
        }
        throw new Error("network down");
      }) as typeof fetch,
    );

    expect(result.connected).toBe(true);
    expect(result.failedAll).toBe(false);
    expect(result.events).toHaveLength(1);
    expect(result.warnings).toEqual(["Could not refresh Work."]);
    expect(JSON.stringify(result)).not.toContain("secret-bbb");
  });

  it("returns 502 without leaking secret URLs when all feeds fail", async () => {
    vi.stubEnv(
      "GOOGLE_CALENDAR_ICS_URLS",
      "Personal=https://calendar.google.com/calendar/ical/super-secret-url/basic.ics",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Not found", { status: 404 })),
    );

    const res = await GET(
      new Request(endpoint, { headers: { "X-Piano-Key": localKey } }),
    );
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain("super-secret-url");
  });

  it("hides Google Calendar from non-owner authenticated accounts", async () => {
    vi.stubEnv(
      "GOOGLE_CALENDAR_ICS_URLS",
      "https://calendar.google.com/calendar/ical/secret/basic.ics",
    );
    const fetchMock = vi.fn(async () =>
      Response.json({
        id: "20000000-0000-4000-8000-000000000002",
        email: "other@example.test",
        email_confirmed_at: "2026-01-01T00:00:00Z",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await GET(
      new Request(endpoint, { headers: { authorization: "Bearer other-token" } }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ connected: false, events: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
