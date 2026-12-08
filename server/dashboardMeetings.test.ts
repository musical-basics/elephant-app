import { describe, expect, it } from "vitest";
import { dashboardMeetings, easternDate, meetingLabel } from "./dashboardMeetings";

const now = new Date("2026-11-21T05:10:00.000Z");

describe("dashboard meetings", () => {
  it("keeps the kind of meeting and drops who it is with", () => {
    expect(meetingLabel("Dentist appointment with Dr. Someone")).toBe("Dentist appointment");
    expect(meetingLabel("Coaching session (Someone)")).toBe("Coaching session");
    expect(meetingLabel("Reminder: dentist tomorrow (Wed Dec 30) at 2:00 PM with Dr. Someone")).toBe(
      "Reminder: dentist tomorrow at 2:00 PM",
    );
    expect(meetingLabel("Cancel the Meshy subscription (it renews Dec 28)")).toBe("Cancel the Meshy subscription");
    expect(meetingLabel("(Someone)")).toBe("Meeting");
  });

  it("uses Eastern days, not UTC ones", () => {
    expect(easternDate(new Date("2026-11-21T04:59:00.000Z"))).toBe("2026-11-20");
    expect(easternDate(new Date("2026-11-21T05:00:00.000Z"))).toBe("2026-11-21");
    expect(easternDate(new Date("2026-07-01T03:59:00.000Z"))).toBe("2026-06-30");
  });

  it("lists only that day's meetings, in time order", () => {
    const items = [
      { title: "Late call with Someone", scheduledAt: "2026-11-22T00:30:00.000Z", completedAt: null },
      { title: "Coaching session (Someone)", scheduledAt: "2026-11-21T15:00:00.000Z", completedAt: "2026-11-21T16:00:00.000Z" },
      { title: "Yesterday", scheduledAt: "2026-11-21T04:30:00.000Z", completedAt: null },
      { title: "Tomorrow", scheduledAt: "2026-11-22T05:00:00.000Z", completedAt: null },
      { title: 5, scheduledAt: "2026-11-21T15:00:00.000Z" },
    ];
    expect(dashboardMeetings(items, "2026-11-21", now)).toEqual({
      as_of: "2026-11-21T05:10:00.000Z",
      date: "2026-11-21",
      meetings_today: 2,
      meetings: [
        { time: "10:00 AM", label: "Coaching session", done: true },
        { time: "7:30 PM", label: "Late call", done: false },
      ],
    });
  });

  it("refuses a bad date or a missing list instead of writing zero", () => {
    expect(() => dashboardMeetings([], "Nov 21", now)).toThrow();
    expect(() => dashboardMeetings(undefined, "2026-11-21", now)).toThrow();
    expect(dashboardMeetings([], "2026-11-21", now).meetings_today).toBe(0);
  });

  it("merges Google Calendar events, sanitizes names, includes all-day items, and deduplicates matching Elephant entries", () => {
    const dec7 = new Date("2026-12-07T05:10:00.000Z");
    const elephantItems = [
      {
        title: "Zoom call with Someone",
        scheduledAt: "2026-12-08T00:15:00.000Z", // 7:15 PM EST Dec 7
        completedAt: null,
      },
      {
        title: "Strawberry coaching with John",
        scheduledAt: "2026-12-07T22:00:00.000Z", // 5:00 PM EST Dec 7
        completedAt: null,
      },
    ];
    const googleEvents = [
      {
        title: "Strawberry coaching with John B. (ACC)",
        scheduledAt: "2026-12-07T22:00:00.000Z", // duplicate of Elephant entry at 5:00 PM
        allDay: false,
      },
      {
        title: "Dentist checkup (Dr. Smith)",
        scheduledAt: "2026-12-07T16:30:00.000Z", // 11:30 AM EST Dec 7
        allDay: false,
      },
      {
        title: "Studio Maintenance Day",
        scheduledAt: "2026-12-07T00:00:00.000Z",
        allDay: true,
        allDayDate: "2026-12-07",
      },
      {
        title: "Someone Student - Piano Lesson",
        scheduledAt: "2026-12-07T20:00:00.000Z", // a lesson: never on the dashboard
        allDay: false,
      },
      {
        title: "Tomorrow Event",
        scheduledAt: "2026-12-08T15:00:00.000Z", // Dec 8 10 AM EST
        allDay: false,
      },
    ];
    expect(dashboardMeetings(elephantItems, "2026-12-07", dec7, googleEvents)).toEqual({
      as_of: "2026-12-07T05:10:00.000Z",
      date: "2026-12-07",
      meetings_today: 4,
      meetings: [
        { time: "All day", label: "Studio Maintenance Day", done: false },
        { time: "11:30 AM", label: "Dentist checkup", done: false },
        { time: "5:00 PM", label: "Strawberry coaching", done: false },
        { time: "7:15 PM", label: "Zoom call", done: false },
      ],
    });
  });
});
