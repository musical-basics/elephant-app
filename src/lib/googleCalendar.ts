export interface GoogleCalendarEvent {
  source: "google-calendar";
  id: string;
  title: string;
  scheduledAt: string;
  endsAt: string;
  allDay: boolean;
  /** YYYY-MM-DD in the event's calendar day when allDay is true, preventing viewer TZ shifts. */
  allDayDate?: string;
  calendarName: string;
  location?: string;
  description?: string;
  meetingUrl?: string;
}

export interface GoogleCalendarFeed {
  connected: boolean;
  events: GoogleCalendarEvent[];
  fetchedAt: string;
  warnings?: string[];
}

/**
 * Drop Google events that are Piano Studio's own copies of a lesson Elephant already shows from Piano Studio:
 * a timed event starting at the same moment as a lesson.
 */
export function withoutStudioCopies(
  events: GoogleCalendarEvent[],
  lessons: { scheduledAt: string }[],
): GoogleCalendarEvent[] {
  const lessonStarts = new Set(lessons.map((lesson) => Date.parse(lesson.scheduledAt)));
  return events.filter(
    (event) => event.allDay || !lessonStarts.has(Date.parse(event.scheduledAt)),
  );
}
