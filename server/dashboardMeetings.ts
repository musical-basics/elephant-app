/**
 * Today's meetings for Lionel's Personal Dashboard (command center brief #1847): each one's time and a short label,
 * never who it is with. Pure, so the nightly runner (scripts/dashboard/meetings.mjs) and the tests share it.
 */
export interface DashboardMeeting {
  /** Eastern wall-clock time, like "2:00 PM". */
  time: string;
  label: string;
  done: boolean;
}

export interface DashboardMeetings {
  as_of: string;
  /** The Eastern day the meetings happen, YYYY-MM-DD. */
  date: string;
  meetings_today: number;
  meetings: DashboardMeeting[];
}

const ZONE = "America/New_York";
const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONE,
  hour: "numeric",
  minute: "2-digit",
});

export function easternDate(at: Date): string {
  return dateFormat.format(at);
}

/** Drop who a meeting is with: any parenthetical, and everything from " with " on. */
export function meetingLabel(title: string): string {
  const label = title
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/\s+with\s.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return label || "Meeting";
}

export interface DashboardExtraEvent {
  title: string;
  scheduledAt: string;
  allDay?: boolean;
  allDayDate?: string;
  completedAt?: string | null;
}

export function dashboardMeetings(
  scheduledItems: unknown,
  date: string,
  now: Date,
  extraEvents: DashboardExtraEvent[] = [],
): DashboardMeetings {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new Error("The date must be YYYY-MM-DD.");
  if (!Array.isArray(scheduledItems))
    throw new Error("The workspace has no scheduled items list.");

  type Entry = {
    allDay: boolean;
    sortMs: number;
    time: string;
    label: string;
    done: boolean;
  };

  const rawEntries: Entry[] = [];
  for (const value of scheduledItems) {
    const item = value as Record<string, unknown> | null;
    if (typeof item?.title !== "string" || typeof item.scheduledAt !== "string")
      continue;
    const at = new Date(item.scheduledAt);
    if (!Number.isFinite(at.getTime()) || easternDate(at) !== date) continue;
    rawEntries.push({
      allDay: false,
      sortMs: at.getTime(),
      time: timeFormat.format(at),
      label: meetingLabel(item.title),
      done: Boolean(item.completedAt),
    });
  }

  const seen = new Set(
    rawEntries.map((e) => `${e.time}|${e.label.toLowerCase()}`),
  );

  for (const extra of extraEvents) {
    if (typeof extra?.title !== "string") continue;
    // Lessons aren't meetings, and Piano Studio's lesson events carry the student's name ("Name - Piano Lesson").
    if (/\bpiano lesson\b/i.test(extra.title)) continue;
    const label = meetingLabel(extra.title);
    if (extra.allDay) {
      const eventDate =
        extra.allDayDate ||
        (Number.isFinite(Date.parse(extra.scheduledAt))
          ? extra.scheduledAt.slice(0, 10)
          : "");
      if (eventDate !== date) continue;
      const key = `All day|${label.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rawEntries.push({
        allDay: true,
        sortMs: 0,
        time: "All day",
        label,
        done: Boolean(extra.completedAt),
      });
      continue;
    }
    const at = new Date(extra.scheduledAt);
    if (!Number.isFinite(at.getTime()) || easternDate(at) !== date) continue;
    const time = timeFormat.format(at);
    const key = `${time}|${label.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rawEntries.push({
      allDay: false,
      sortMs: at.getTime(),
      time,
      label,
      done: Boolean(extra.completedAt),
    });
  }

  const meetings = rawEntries
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return a.sortMs - b.sortMs || a.label.localeCompare(b.label);
    })
    .map(({ time, label, done }) => ({ time, label, done }));

  return {
    as_of: now.toISOString(),
    date,
    meetings_today: meetings.length,
    meetings,
  };
}
