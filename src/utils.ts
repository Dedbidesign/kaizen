import { ItemKind, PlanItem } from "./types";

export const pad = (n: number) => String(n).padStart(2, "0");

export function toISO(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromISO(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso: string, n: number): string {
  const d = fromISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function diffDays(a: string, b: string): number {
  return Math.round((fromISO(a).getTime() - fromISO(b).getTime()) / 86400000);
}

export function mondayOf(iso: string): string {
  const d = fromISO(iso);
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  return toISO(d);
}

export function minsToHHMM(m: number): string {
  const c = Math.max(0, Math.min(23 * 60 + 59, Math.round(m)));
  return `${pad(Math.floor(c / 60))}:${pad(c % 60)}`;
}

export function hhmmToMins(s: string): number | null {
  if (!s) return null;
  const [h, m] = s.split(":").map(Number);
  return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
}

export function fmtTime(m: number | null): string {
  if (m == null) return "";
  const h = Math.floor(m / 60);
  const min = m % 60;
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(min)} ${ap}`;
}

export function fmtHourShort(h: number): string {
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${ap}`;
}

export function fmtDur(m: number): string {
  if (!m) return "";
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h && r) return `${h} Hr ${r} Min`;
  return h ? `${h} Hr` : `${r} Min`;
}

export function fmtShort(iso: string): string {
  return fromISO(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function uid(): string {
  return "p_" + Math.random().toString(36).slice(2, 9);
}

export function findFreeSlot(items: PlanItem[], iso: string, duration: number): number {
  const booked = items
    .filter((i) => i.date === iso && i.kind !== "deadline" && i.start != null)
    .sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  let cursor = 9 * 60;
  for (const ev of booked) {
    if ((ev.start ?? 0) - cursor >= duration) return cursor;
    cursor = Math.max(cursor, (ev.start ?? 0) + (ev.duration || 60));
  }
  return Math.min(20 * 60 - duration, Math.max(8 * 60, cursor));
}

export interface ParsedAdd {
  title: string;
  kind: ItemKind;
  isTask: boolean;
  date: string | null;
  start: number | null;
  duration: number;
}

export function parseQuick(
  raw: string,
  defaultKind: ItemKind | "task",
  selectedDate: string,
  todayISO: string
): ParsedAdd {
  let text = raw.trim();
  const isTask = defaultKind === "task";
  const kind: ItemKind = isTask ? "work" : defaultKind;
  let date: string | null = isTask ? null : selectedDate;
  let start: number | null = null;
  let duration = kind === "meeting" ? 30 : 60;

  if (!isTask) {
    if (/\btomorrow\b/i.test(text)) {
      date = addDays(todayISO, 1);
      text = text.replace(/\btomorrow\b/gi, "");
    } else if (/\btoday\b/i.test(text)) {
      date = todayISO;
      text = text.replace(/\btoday\b/gi, "");
    } else {
      const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
      for (let i = 0; i < 7; i++) {
        const re = new RegExp(`\\b${days[i]}\\b`, "i");
        if (re.test(text)) {
          date = addDays(todayISO, (i - fromISO(todayISO).getDay() + 7) % 7 || 7);
          text = text.replace(re, "");
          break;
        }
      }
    }
  }

  const dm = text.match(/\b(\d+(?:\.\d+)?)\s*(h|hr|hrs|m|min|mins)\b/i);
  if (dm) {
    duration = dm[2].toLowerCase().startsWith("h")
      ? Math.round(parseFloat(dm[1]) * 60)
      : Math.round(parseFloat(dm[1]));
    text = text.replace(dm[0], "");
  }

  const tm = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (tm && (tm[3] || tm[2])) {
    let h = Number(tm[1]);
    const m = Number(tm[2] || 0);
    const ap = (tm[3] || "").toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      start = h * 60 + m;
      text = text.replace(tm[0], "");
    }
  }

  return {
    title: text.replace(/\s+/g, " ").trim() || "Untitled",
    kind,
    isTask,
    date,
    start,
    duration: kind === "deadline" ? 0 : duration,
  };
}
