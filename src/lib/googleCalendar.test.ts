import { describe, expect, it } from "vitest";
import { withoutStudioCopies } from "./googleCalendar";
import type { GoogleCalendarEvent } from "./googleCalendar";

const event = (id: string, scheduledAt: string, allDay = false): GoogleCalendarEvent => ({
  source: "google-calendar",
  id,
  title: `Event ${id}`,
  scheduledAt,
  endsAt: scheduledAt,
  allDay,
  calendarName: "Calendar",
});

describe("Google Calendar beside Piano Studio", () => {
  it("shows a lesson once when Google holds a copy of it", () => {
    const lessons = [{ scheduledAt: "2026-12-08T18:15:00.000Z" }];
    const events = [
      event("copy", "2026-12-08T18:15:00Z"),
      event("other", "2026-12-08T18:30:00Z"),
      event("all-day", "2026-12-08T18:15:00Z", true),
    ];
    expect(withoutStudioCopies(events, lessons).map((e) => e.id)).toEqual(["other", "all-day"]);
    expect(withoutStudioCopies(events, [])).toEqual(events);
  });
});
