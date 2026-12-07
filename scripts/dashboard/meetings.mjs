// Node >=22.18. Nightly, soon after midnight Eastern: writes today's Elephant meetings for Lionel's Personal Dashboard
// (command center brief #1847) to ~/.config/lionel-dashboard/schedule/<YYYY-MM-DD>.json. Times and short labels only
// (no one's name), private to this Mac, never in git. Reads the workspace; changes nothing.
//   node scripts/dashboard/meetings.mjs [--date YYYY-MM-DD] [--dry-run]
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { loadRootEnv } from "../db/env.mjs";
import { dashboardMeetings, easternDate } from "../../server/dashboardMeetings.ts";
import { fetchGoogleCalendarFeeds } from "../../server/googleCalendar.ts";

function shiftDate(ymd, deltaDays) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function loadGoogleCalendarUrls(env) {
  if (env.GOOGLE_CALENDAR_ICS_URLS && env.GOOGLE_CALENDAR_ICS_URLS.trim()) {
    return env.GOOGLE_CALENDAR_ICS_URLS;
  }
  const fallbackFile = path.join(
    os.homedir(),
    ".config",
    "lionel-dashboard",
    "google-calendar-ics-urls",
  );
  if (existsSync(fallbackFile)) {
    return readFileSync(fallbackFile, "utf8");
  }
  return "";
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const dateFlag = args.indexOf("--date");
const now = new Date();
const date = dateFlag === -1 ? easternDate(now) : args[dateFlag + 1];
const dateValue = dateFlag === -1 ? -1 : dateFlag + 1;
if (
  (dateFlag !== -1 && !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) ||
  args.some((arg, index) => arg !== "--dry-run" && arg !== "--date" && index !== dateValue)
) {
  console.error("Usage: node scripts/dashboard/meetings.mjs [--date YYYY-MM-DD] [--dry-run]");
  process.exit(1);
}

try {
  const env = loadRootEnv();
  if (!env.VITE_SUPABASE_URL || !env.ELEPHANT_SUPABASE_SERVICE_KEY)
    throw new Error("The Elephant database settings are missing from .env.local.");
  const client = createClient(env.VITE_SUPABASE_URL, env.ELEPHANT_SUPABASE_SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const read = await client.rpc("elephant_read_desktop", {
    p_workspace_id: env.ELEPHANT_WORKSPACE_ID || "desktop",
  });
  if (read.error || !read.data?.data) throw new Error("Could not read the Elephant workspace.");

  let googleEvents = [];
  const icsUrls = loadGoogleCalendarUrls(env);
  if (icsUrls) {
    const feed = await fetchGoogleCalendarFeeds(
      icsUrls,
      shiftDate(date, -1),
      shiftDate(date, 1),
    );
    if (feed.failedAll) {
      console.error(`${now.toISOString()} warning: Google Calendar feed could not refresh; continuing with Elephant meetings only.`);
    } else {
      if (feed.warnings.length > 0) {
        console.error(`${now.toISOString()} warning: ${feed.warnings.join(" ")}`);
      }
      googleEvents = feed.events;
    }
  }

  const result = dashboardMeetings(read.data.data.scheduledItems, date, now, googleEvents);
  const json = `${JSON.stringify(result, null, 2)}\n`;
  if (dryRun) {
    process.stdout.write(json);
  } else {
    const folder = path.join(os.homedir(), ".config", "lionel-dashboard", "schedule");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const file = path.join(folder, `${date}.json`);
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, json, { mode: 0o600 });
    renameSync(temporary, file);
    console.log(`${now.toISOString()} wrote ${file}: ${result.meetings_today} meeting(s)`);
  }
} catch (error) {
  console.error(`${now.toISOString()} dashboard meetings failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exit(1);
}
