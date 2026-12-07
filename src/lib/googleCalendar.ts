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
