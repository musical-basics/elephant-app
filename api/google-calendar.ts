import { createClient } from "@supabase/supabase-js";
import { fetchGoogleCalendarFeeds } from "../server/googleCalendar.js";
import { hasLocalPianoAccess } from "../server/localPianoAccess.js";
import { validDate } from "../server/pianoLessons.js";

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      Vary: "Authorization, X-Piano-Key",
    },
  });
}

const clientOptions = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
  global: {
    fetch: (input: RequestInfo | URL, init?: RequestInit) =>
      fetch(input, { ...init, signal: AbortSignal.timeout(10_000) }),
  },
};

type Credentials = { token?: string; localAccess: boolean };

/** Checked before any external fetch, so unauthenticated requests do nothing. */
function credentials(request: Request): Credentials | Response {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/i)?.[1];
  const localAccess = hasLocalPianoAccess(request);
  return token || localAccess
    ? { token, localAccess }
    : json(
        {
          error:
            "Open your private calendar link to connect Google Calendar.",
        },
        401,
      );
}

/**
 * Same private capability or verified owner account check as Piano Studio.
 * Returns "owner", "other" for a valid non-owner account, or an error response.
 */
async function authorize({
  token,
  localAccess,
}: Credentials): Promise<"owner" | "other" | Response> {
  if (localAccess) return "owner";
  const authUrl = process.env.VITE_SUPABASE_URL;
  const authKey =
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;
  const ownerId = process.env.PIANO_STUDIO_OWNER_ID;
  if (!authUrl || !authKey || !ownerId) {
    return "other";
  }
  const auth = createClient(authUrl, authKey, clientOptions);
  const {
    data: { user },
    error,
  } = await auth.auth.getUser(token);
  if (error || !user) {
    return json({ error: "Sign in again to view Google Calendar." }, 401);
  }
  return user.id === ownerId && user.email_confirmed_at ? "owner" : "other";
}

/** Read-only bridge. Secret Google Calendar iCal URLs stay server-only. */
export async function GET(request: Request): Promise<Response> {
  const supplied = credentials(request);
  if (supplied instanceof Response) return supplied;

  const url = new URL(request.url);
  const from = url.searchParams.get("from") || "";
  const to = url.searchParams.get("to") || "";
  const span = Date.parse(to) - Date.parse(from);
  if (!validDate(from) || !validDate(to) || span < 0 || span > 63 * 86_400_000) {
    return json({ error: "Choose a calendar range of up to 63 days." }, 400);
  }

  try {
    const access = await authorize(supplied);
    if (access instanceof Response) return access;
    if (access === "other") {
      return json({
        connected: false,
        events: [],
        fetchedAt: new Date().toISOString(),
      });
    }

    const result = await fetchGoogleCalendarFeeds(
      process.env.GOOGLE_CALENDAR_ICS_URLS,
      from,
      to,
    );

    if (!result.connected) {
      return json({
        connected: false,
        events: [],
        fetchedAt: new Date().toISOString(),
      });
    }

    if (result.failedAll) {
      return json(
        { error: "Google Calendar could not refresh. Please try again." },
        502,
      );
    }

    return json({
      connected: true,
      events: result.events,
      ...(result.warnings.length > 0 ? { warnings: result.warnings } : {}),
      fetchedAt: new Date().toISOString(),
    });
  } catch {
    return json(
      { error: "Google Calendar could not refresh. Please try again." },
      502,
    );
  }
}
