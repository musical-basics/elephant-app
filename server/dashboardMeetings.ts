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

export function dashboardMeetings(
  scheduledItems: unknown,
  date: string,
  now: Date,
): DashboardMeetings {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new Error("The date must be YYYY-MM-DD.");
  if (!Array.isArray(scheduledItems))
    throw new Error("The workspace has no scheduled items list.");
  const meetings = scheduledItems
    .flatMap((value) => {
      const item = value as Record<string, unknown> | null;
      if (typeof item?.title !== "string" || typeof item.scheduledAt !== "string")
        return [];
      const at = new Date(item.scheduledAt);
      if (!Number.isFinite(at.getTime()) || easternDate(at) !== date) return [];
      return [{ at, title: item.title, done: Boolean(item.completedAt) }];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map(({ at, title, done }) => ({
      time: timeFormat.format(at),
      label: meetingLabel(title),
      done,
    }));
  return {
    as_of: now.toISOString(),
    date,
    meetings_today: meetings.length,
    meetings,
  };
}
