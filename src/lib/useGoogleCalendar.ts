import { useCallback, useEffect, useState } from "react";
import type { GoogleCalendarFeed } from "./googleCalendar";

interface FeedState {
  key: string;
  feed: GoogleCalendarFeed | null;
  error: string | null;
  loading: boolean;
}

export function useGoogleCalendar(
  token: string | null,
  from: string,
  to: string,
  localKey: string | null = null,
) {
  const key = JSON.stringify([token, localKey, from, to]);
  const connected = Boolean(token || localKey);
  const [state, setState] = useState<FeedState>({
    key: "",
    feed: null,
    error: null,
    loading: false,
  });
  const [refreshId, setRefreshId] = useState(0);
  const refresh = useCallback(() => setRefreshId((id) => id + 1), []);
  const headers = useCallback(
    (): Record<string, string> =>
      localKey
        ? { "X-Piano-Key": localKey }
        : { Authorization: `Bearer ${token}` },
    [token, localKey],
  );

  useEffect(() => {
    if (!connected) return;
    let active = true;
    let pending = false;
    let controller: AbortController | null = null;

    async function load() {
      if (pending || document.visibilityState === "hidden") return;
      pending = true;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 15_000);
      setState((previous) => ({
        key,
        feed: previous.key === key ? previous.feed : null,
        error: null,
        loading: true,
      }));
      try {
        const response = await fetch(
          `/api/google-calendar?${new URLSearchParams({ from, to })}`,
          {
            headers: headers(),
            cache: "no-store",
            signal: controller.signal,
          },
        );
        const contentType = response.headers.get("content-type") || "";
        // Local Vite dev server without Vercel API routes returns HTML/404: degrade silently.
        if (response.status === 404 || !contentType.includes("application/json")) {
          if (active) {
            setState({
              key,
              feed: {
                connected: false,
                events: [],
                fetchedAt: new Date().toISOString(),
              },
              error: null,
              loading: false,
            });
          }
          return;
        }
        if (!response.ok) {
          throw new Error(
            response.status === 401
              ? localKey
                ? "This calendar link has expired. Open your private calendar link again."
                : "Sign in again to refresh Google Calendar."
              : "Google Calendar could not refresh. Please try again.",
          );
        }
        const feed = (await response.json()) as GoogleCalendarFeed;
        if (typeof feed.connected !== "boolean" || !Array.isArray(feed.events)) {
          throw new Error("Google Calendar could not refresh. Please try again.");
        }
        if (active) setState({ key, feed, error: null, loading: false });
      } catch (error) {
        if (active) {
          setState((previous) => ({
            key,
            feed: previous.key === key ? previous.feed : null,
            error:
              error instanceof Error && error.name !== "AbortError"
                ? error.message
                : "Google Calendar timed out. Please try again.",
            loading: false,
          }));
        }
      } finally {
        window.clearTimeout(timeout);
        pending = false;
      }
    }

    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    const interval = window.setInterval(() => void load(), 120_000);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [token, localKey, connected, from, to, key, refreshId, headers]);

  const current = connected && state.key === key ? state : null;
  return {
    feed: current?.feed ?? null,
    error: current?.error ?? null,
    loading: connected && (current?.loading ?? true),
    refresh,
  };
}
