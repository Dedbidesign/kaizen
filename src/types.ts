export type ItemKind = "work" | "meeting" | "deadline";
export type ViewId = "today" | "calendar" | "tasks";
export type CardColor = "auto" | "gold" | "slate" | "lime" | "lavender" | "rose" | "sea";

export interface StepItem {
  id: string;
  text: string;
  done: boolean;
}

export interface PlanItem {
  id: string;
  title: string;
  shortLabel: string;
  kind: ItemKind;
  color?: CardColor;
  date: string | null; // YYYY-MM-DD, null = unscheduled task
  start: number | null; // minutes from midnight
  duration: number; // minutes (0 for deadline)
  done: boolean;
  people: string[]; // monogram initials e.g. ["KR", "OM"]
  location: string;
  notes: string;
  steps: StepItem[];
  source?: "local" | "google";
  googleEventId?: string;
}

export interface GoogleAccount {
  email: string;
  name: string;
  picture?: string;
  mode: "oauth" | "demo";
  lastSyncedAt: string;
}
