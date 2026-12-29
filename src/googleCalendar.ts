import { GoogleAccount, PlanItem } from "./types";
import { addDays, pad, toISO } from "./utils";

export const GOOGLE_ACCOUNT_KEY = "planner_google_account_v1";
export const GOOGLE_CLIENT_ID_KEY = "planner_google_client_id";

const SCOPES =
  "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile";

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            prompt?: string;
            callback: (resp: { access_token?: string; error?: string; error_description?: string }) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => { requestAccessToken: (override?: { prompt?: string }) => void };
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

let gsiPromise: Promise<void> | null = null;

export function isValidGoogleClientId(id: string): boolean {
  return /^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(id.trim());
}

export function sanitizeHttpsUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function stripHtmlSafe(raw?: string): string {
  if (!raw) return "";
  try {
    const doc = new DOMParser().parseFromString(raw, "text/html");
    return (doc.body.textContent || "").replace(/\s+/g, " ").trim().slice(0, 240);
  } catch {
    return raw.replace(/[<>]/g, "").trim().slice(0, 240);
  }
}

export function getSavedClientId(): string {
  const envId = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_GOOGLE_CLIENT_ID || "";
  if (envId.trim()) return envId.trim();
  try {
    return (localStorage.getItem(GOOGLE_CLIENT_ID_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function saveClientId(id: string) {
  try {
    const clean = id.trim();
    if (clean) localStorage.setItem(GOOGLE_CLIENT_ID_KEY, clean);
    else localStorage.removeItem(GOOGLE_CLIENT_ID_KEY);
  } catch {
    /* ignore */
  }
}

export function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gsiPromise) return gsiPromise;
  gsiPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.referrerPolicy = "no-referrer";
    script.onload = () => resolve();
    script.onerror = () => {
      gsiPromise = null;
      reject(new Error("Could not load Google Sign-In script. Check your internet connection."));
    };
    document.head.appendChild(script);
  });
  return gsiPromise;
}

export async function requestGoogleToken(clientId: string, promptMode = "select_account"): Promise<string> {
  if (!isValidGoogleClientId(clientId)) {
    throw new Error("Invalid Google OAuth Client ID format (expected *.apps.googleusercontent.com).");
  }
  await loadGoogleScript();
  if (!window.google?.accounts?.oauth2) {
    throw new Error("Google Identity Services is unavailable.");
  }
  return new Promise<string>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      prompt: promptMode,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || "Google sign-in was cancelled."));
          return;
        }
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err?.message || "Google sign-in popup was blocked or closed."));
      },
    });
    client.requestAccessToken({ prompt: promptMode });
  });
}

export async function fetchGoogleProfile(accessToken: string): Promise<GoogleAccount> {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error("Failed to read Gmail profile.");
  }
  const data = (await res.json()) as { email?: string; name?: string; picture?: string };
  const safeEmail = (data.email || "gmail-user@gmail.com").trim().slice(0, 120);
  const safeName = (data.name || safeEmail.split("@")[0] || "Google User").trim().slice(0, 60);
  return {
    email: safeEmail,
    name: safeName,
    picture: sanitizeHttpsUrl(data.picture),
    mode: "oauth",
    lastSyncedAt: new Date().toISOString(),
  };
}

interface GCalEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  hangoutLink?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: Array<{ displayName?: string; email?: string }>;
}

function initialsFor(nameOrEmail?: string): string {
  if (!nameOrEmail) return "G";
  const clean = nameOrEmail.split("@")[0].replace(/[^a-zA-Z\s._-]/g, " ").trim();
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || "G";
}

export async function fetchGoogleCalendarEvents(accessToken: string, todayISO: string): Promise<PlanItem[]> {
  const minDate = new Date(`${addDays(todayISO, -7)}T00:00:00`);
  const maxDate = new Date(`${addDays(todayISO, 38)}T23:59:59`);
  const params = new URLSearchParams({
    timeMin: minDate.toISOString(),
    timeMax: maxDate.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "100",
  });

  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    if (res.status === 401) throw new Error("Google session expired. Please reconnect.");
    throw new Error(`Google Calendar sync failed (${res.status}).`);
  }

  const data = (await res.json()) as { items?: GCalEvent[] };
  const rawEvents = (data.items || []).filter((e) => e.status !== "cancelled");

  return rawEvents.map((ev): PlanItem => {
    const title = (ev.summary || "Untitled Event").trim();
    const shortLabel = title.split(" ").slice(0, 2).join(" ");
    const attendees = (ev.attendees || [])
      .slice(0, 3)
      .map((a) => initialsFor(a.displayName || a.email));
    const isMeeting = Boolean(ev.hangoutLink || (ev.attendees && ev.attendees.length > 1));

    if (ev.start?.dateTime) {
      const startDt = new Date(ev.start.dateTime);
      const endDt = ev.end?.dateTime ? new Date(ev.end.dateTime) : new Date(startDt.getTime() + 30 * 60000);
      const dateISO = `${startDt.getFullYear()}-${pad(startDt.getMonth() + 1)}-${pad(startDt.getDate())}`;
      const startMins = startDt.getHours() * 60 + startDt.getMinutes();
      const dur = Math.max(15, Math.round((endDt.getTime() - startDt.getTime()) / 60000));
      return {
        id: `gcal_${ev.id}`,
        googleEventId: ev.id,
        source: "google",
        title,
        shortLabel,
        kind: isMeeting ? "meeting" : "work",
        date: dateISO,
        start: startMins,
        duration: dur,
        done: false,
        people: attendees,
        location: (ev.location || (ev.hangoutLink ? "Google Meet" : "")).trim().slice(0, 120),
        notes: stripHtmlSafe(ev.description),
        steps: [],
      };
    }

    const allDayDate = ev.start?.date || todayISO;
    return {
      id: `gcal_${ev.id}`,
      googleEventId: ev.id,
      source: "google",
      title,
      shortLabel,
      kind: "deadline",
      date: allDayDate,
      start: null,
      duration: 0,
      done: false,
      people: attendees,
      location: (ev.location || "").trim().slice(0, 120),
      notes: stripHtmlSafe(ev.description),
      steps: [],
    };
  });
}

export function buildDemoGoogleEvents(todayISO: string): PlanItem[] {
  const tomorrow = addDays(todayISO, 1);
  const day2 = addDays(todayISO, 2);
  return [
    {
      id: "gcal_demo_1",
      googleEventId: "demo_1",
      source: "google",
      title: "Gmail Sync: Design Sync",
      shortLabel: "Design Sync",
      kind: "meeting",
      date: todayISO,
      start: 11 * 60 + 30,
      duration: 30,
      done: false,
      people: ["AL", "MK"],
      location: "Google Meet",
      notes: "Imported from Google Calendar (primary).",
      steps: [],
    },
    {
      id: "gcal_demo_2",
      googleEventId: "demo_2",
      source: "google",
      title: "Weekly Ops Check-in",
      shortLabel: "Ops Check-in",
      kind: "meeting",
      date: tomorrow,
      start: 10 * 60,
      duration: 45,
      done: false,
      people: ["JR"],
      location: "Google Meet",
      notes: "Synced from Google Calendar.",
      steps: [],
    },
    {
      id: "gcal_demo_3",
      googleEventId: "demo_3",
      source: "google",
      title: "Q1 Roadmap Lock",
      shortLabel: "Roadmap Lock",
      kind: "deadline",
      date: day2,
      start: null,
      duration: 0,
      done: false,
      people: [],
      location: "",
      notes: "All-day Google Calendar event.",
      steps: [],
    },
  ];
}

export function formatSyncTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  } catch {
    return "Just now";
  }
}

export function revokeGoogleToken(token: string | null) {
  if (!token) return;
  try {
    window.google?.accounts?.oauth2?.revoke(token);
  } catch {
    /* ignore */
  }
}

export function getOrigin(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return toISO(new Date());
}
