import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  User,
} from "lucide-react";
import { BottomSheet } from "./components/BottomSheet";
import { buildSeed } from "./data";
import {
  GOOGLE_ACCOUNT_KEY,
  buildDemoGoogleEvents,
  fetchGoogleCalendarEvents,
  fetchGoogleProfile,
  formatSyncTime,
  getSavedClientId,
  isValidGoogleClientId,
  requestGoogleToken,
  revokeGoogleToken,
  sanitizeHttpsUrl,
} from "./googleCalendar";
import { CardColor, GoogleAccount, ItemKind, PlanItem, StepItem, ViewId } from "./types";
import {
  addDays,
  diffDays,
  findFreeSlot,
  fmtDur,
  fmtShort,
  fmtTime,
  fromISO,
  hhmmToMins,
  minsToHHMM,
  mondayOf,
  pad,
  parseQuick,
  toISO,
  uid,
} from "./utils";

const STORE_KEY = "planner_editorial_v5";
const PREV_STORE_KEY = "planner_editorial_v4";
const ONBOARD_KEY = "planner_onboarded_v2";
const SEED_IDS = new Set([
  "m1", "m2", "w1", "w2", "w3", "w4", "w5", "d1", "d2", "d3", "t1", "t2", "t3", "t4",
]);

function loadItems(todayISO: string): PlanItem[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    const prevRaw = localStorage.getItem(PREV_STORE_KEY);
    if (prevRaw) {
      const parsed = JSON.parse(prevRaw);
      if (Array.isArray(parsed)) {
        return parsed.filter((i: PlanItem) => i && typeof i.id === "string" && !SEED_IDS.has(i.id));
      }
    }
  } catch {
    /* ignore */
  }
  return buildSeed(todayISO);
}

const CARD_COLOR_OPTIONS: Array<{ id: CardColor; label: string; hex: string }> = [
  { id: "auto", label: "Auto", hex: "#ffffff" },
  { id: "gold", label: "Honey Gold", hex: "#ecc276" },
  { id: "slate", label: "Stone Slate", hex: "#c5cfd0" },
  { id: "lime", label: "Acid Lime", hex: "#e6fb73" },
  { id: "lavender", label: "Lavender", hex: "#c8c0dc" },
  { id: "rose", label: "Rose", hex: "#d4adb7" },
  { id: "sea", label: "Seafoam", hex: "#b2d2d5" },
];

const ACCENT_THEMES: Array<{ id: string; label: string; hex: string }> = [
  { id: "obsidian", label: "Obsidian", hex: "#141916" },
  { id: "pine", label: "Pine", hex: "#102e1c" },
  { id: "cobalt", label: "Cobalt", hex: "#1d4ed8" },
  { id: "terracotta", label: "Terracotta", hex: "#b45309" },
  { id: "plum", label: "Plum", hex: "#6d28d9" },
];

export const App: React.FC = () => {
  const todayISO = useMemo(() => toISO(new Date()), []);
  const [items, setItems] = useState<PlanItem[]>(() => loadItems(todayISO));
  const [view, setView] = useState<ViewId>("today");
  const [selectedDate, setSelectedDate] = useState(todayISO);
  const [monthCursor, setMonthCursor] = useState(() => fromISO(todayISO));
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Interactive 3-step onboarding
  const [onboardOpen, setOnboardOpen] = useState<boolean>(
    () => !localStorage.getItem(ONBOARD_KEY)
  );
  const [obStep, setObStep] = useState(0);
  const [obDemoOpen, setObDemoOpen] = useState(false);
  const [userName, setUserName] = useState<string>(
    () => localStorage.getItem("planner_user_name") || ""
  );

  // Sheets
  const [addOpen, setAddOpen] = useState(false);
  const [addKind, setAddKind] = useState<ItemKind | "task">("meeting");
  const [addRaw, setAddRaw] = useState("");
  const [addDate, setAddDate] = useState(todayISO);
  const [addTime, setAddTime] = useState("10:00");
  const [addAutoTime, setAddAutoTime] = useState(false);
  const [addDur, setAddDur] = useState("30");
  const [addColor, setAddColor] = useState<CardColor>("auto");
  const [addSteps, setAddSteps] = useState<StepItem[]>([]);
  const [addStepDraft, setAddStepDraft] = useState("");

  // Top-of-Tasks composer
  const [taskKindMode, setTaskKindMode] = useState<"task" | "deadline">("task");
  const [taskDateOn, setTaskDateOn] = useState(false);
  const [taskDateVal, setTaskDateVal] = useState(todayISO);
  const [taskStepsDraft, setTaskStepsDraft] = useState<StepItem[]>([]);
  const [taskStepInput, setTaskStepInput] = useState("");
  const [taskComposerOpen, setTaskComposerOpen] = useState(false);
  const [searchFilter, setSearchFilter] = useState<"none" | "today" | "deadline" | "task">("none");

  const [editId, setEditId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editKind, setEditKind] = useState<ItemKind>("work");
  const [editColor, setEditColor] = useState<CardColor>("auto");
  const [editDate, setEditDate] = useState(todayISO);
  const [editTime, setEditTime] = useState("10:00");
  const [editDur, setEditDur] = useState("45");
  const [editLoc, setEditLoc] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editSteps, setEditSteps] = useState<StepItem[]>([]);
  const [newStep, setNewStep] = useState("");

  const [accentColor, setAccentColor] = useState<string>(
    () => localStorage.getItem("planner_accent_theme") || "#141916"
  );

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [inlineTask, setInlineTask] = useState("");

  // Google Account & Calendar sync
  const [googleAccount, setGoogleAccount] = useState<GoogleAccount | null>(() => {
    try {
      const raw = localStorage.getItem(GOOGLE_ACCOUNT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<GoogleAccount>;
      if (!parsed || typeof parsed.email !== "string" || typeof parsed.name !== "string") return null;
      return {
        email: parsed.email.slice(0, 120),
        name: parsed.name.slice(0, 60),
        picture: sanitizeHttpsUrl(parsed.picture),
        mode: parsed.mode === "oauth" ? "oauth" : "demo",
        lastSyncedAt: typeof parsed.lastSyncedAt === "string" ? parsed.lastSyncedAt : new Date().toISOString(),
      };
    } catch {
      return null;
    }
  });
  const [accountOpen, setAccountOpen] = useState(false);
  const [gcalBusy, setGcalBusy] = useState(false);
  const [gcalError, setGcalError] = useState<string | null>(null);
  const googleTokenRef = useRef<string | null>(null);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const undoRef = useRef<PlanItem[] | null>(null);
  const toastTimer = useRef<number | null>(null);
  const scrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [view]);

  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(items));
    } catch {
      /* ignore */
    }
  }, [items]);

  function finishOnboarding() {
    localStorage.setItem(ONBOARD_KEY, "1");
    if (userName.trim()) localStorage.setItem("planner_user_name", userName.trim());
    setOnboardOpen(false);
  }

  function notify(msg: string, snapshot?: PlanItem[]) {
    undoRef.current = snapshot || null;
    setToastMsg(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 3800);
  }

  function handleUndo() {
    if (!undoRef.current) return;
    setItems(undoRef.current);
    undoRef.current = null;
    setToastMsg(null);
  }

  function mergeGoogleItems(synced: PlanItem[]) {
    setItems((prev) => [...prev.filter((i) => i.source !== "google"), ...synced]);
  }

  async function handleGoogleConnect() {
    const cid = getSavedClientId();
    if (!cid || !isValidGoogleClientId(cid)) {
      setGcalError("Google sign-in is not configured for this environment yet. Use Preview with sample Gmail below.");
      return;
    }
    setGcalBusy(true);
    setGcalError(null);
    try {
      const token = await requestGoogleToken(cid, "select_account");
      googleTokenRef.current = token;
      const profile = await fetchGoogleProfile(token);
      const events = await fetchGoogleCalendarEvents(token, todayISO);
      mergeGoogleItems(events);
      localStorage.setItem(GOOGLE_ACCOUNT_KEY, JSON.stringify(profile));
      setGoogleAccount(profile);
      if (!userName.trim() && profile.name) {
        const first = profile.name.split(" ")[0];
        setUserName(first);
        localStorage.setItem("planner_user_name", first);
      }
      setAccountOpen(false);
      notify(`Synced ${events.length} Google Calendar event${events.length === 1 ? "" : "s"}`);
    } catch (err) {
      setGcalError(err instanceof Error ? err.message : "Could not connect to Google.");
    } finally {
      setGcalBusy(false);
    }
  }

  function handleGoogleDemo() {
    const demoAccount: GoogleAccount = {
      email: "alex.morgan@gmail.com",
      name: "Alex Morgan",
      mode: "demo",
      lastSyncedAt: new Date().toISOString(),
    };
    const events = buildDemoGoogleEvents(todayISO);
    mergeGoogleItems(events);
    localStorage.setItem(GOOGLE_ACCOUNT_KEY, JSON.stringify(demoAccount));
    setGoogleAccount(demoAccount);
    if (!userName.trim()) {
      setUserName("Alex");
      localStorage.setItem("planner_user_name", "Alex");
    }
    setGcalError(null);
    setAccountOpen(false);
    notify(`Connected ${demoAccount.email} (${events.length} events)`);
  }

  async function handleGoogleSync() {
    if (!googleAccount) return;
    setGcalBusy(true);
    setGcalError(null);
    try {
      if (googleAccount.mode === "demo") {
        const events = buildDemoGoogleEvents(todayISO);
        mergeGoogleItems(events);
        const updated = { ...googleAccount, lastSyncedAt: new Date().toISOString() };
        localStorage.setItem(GOOGLE_ACCOUNT_KEY, JSON.stringify(updated));
        setGoogleAccount(updated);
        notify(`Synced ${events.length} events`);
        return;
      }
      const cid = getSavedClientId();
      let token = googleTokenRef.current;
      if (!token) {
        if (!cid) throw new Error("Missing Google OAuth Client ID.");
        token = await requestGoogleToken(cid, "");
        googleTokenRef.current = token;
      }
      let events: PlanItem[];
      try {
        events = await fetchGoogleCalendarEvents(token, todayISO);
      } catch {
        if (!cid) throw new Error("Google session expired. Please reconnect.");
        token = await requestGoogleToken(cid, "");
        googleTokenRef.current = token;
        events = await fetchGoogleCalendarEvents(token, todayISO);
      }
      mergeGoogleItems(events);
      const updated = { ...googleAccount, lastSyncedAt: new Date().toISOString() };
      localStorage.setItem(GOOGLE_ACCOUNT_KEY, JSON.stringify(updated));
      setGoogleAccount(updated);
      notify(`Synced ${events.length} Google Calendar event${events.length === 1 ? "" : "s"}`);
    } catch (err) {
      setGcalError(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setGcalBusy(false);
    }
  }

  function handleGoogleDisconnect() {
    if (googleAccount?.mode === "oauth") {
      revokeGoogleToken(googleTokenRef.current);
    }
    if (googleAccount?.mode === "demo" && userName === "Alex") {
      setUserName("");
      localStorage.removeItem("planner_user_name");
    }
    googleTokenRef.current = null;
    localStorage.removeItem(GOOGLE_ACCOUNT_KEY);
    setGoogleAccount(null);
    setItems((prev) => prev.filter((i) => i.source !== "google"));
    setGcalError(null);
    setAccountOpen(false);
    notify("Google Calendar disconnected");
  }

  function accountInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.slice(0, 2).toUpperCase() || "G";
  }

  function openAdd(kind: ItemKind | "task" = "meeting", presetDate?: string, presetHour?: number) {
    setAddKind(kind);
    setAddRaw("");
    setAddDate(presetDate || selectedDate);
    setAddTime(presetHour != null ? minsToHHMM(presetHour * 60) : "10:00");
    setAddAutoTime(presetHour == null);
    setAddDur("30");
    setAddColor("auto");
    setAddSteps([]);
    setAddStepDraft("");
    setAddOpen(true);
  }

  function stepAddTime(deltaMins: number) {
    setAddAutoTime(false);
    const cur = hhmmToMins(addTime) ?? 600;
    const next = (cur + deltaMins + 1440) % 1440;
    setAddTime(minsToHHMM(next));
  }

  const parsedAdd = useMemo(
    () => parseQuick(addRaw, addKind, addDate || selectedDate, todayISO),
    [addRaw, addKind, addDate, selectedDate, todayISO]
  );

  function submitAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!addRaw.trim()) return;
    const prev = items;
    const targetDate = parsedAdd.isTask ? null : (addDate || parsedAdd.date);
    const manualMins = !addAutoTime && addTime ? hhmmToMins(addTime) : null;
    const durMins = Number(addDur) || parsedAdd.duration || 30;
    const chosenStart =
      parsedAdd.isTask || parsedAdd.kind === "deadline"
        ? null
        : manualMins ?? parsedAdd.start ?? findFreeSlot(items, targetDate!, durMins);
    const created: PlanItem = {
      id: uid(),
      title: parsedAdd.title,
      shortLabel: parsedAdd.title.split(" ").slice(0, 2).join(" "),
      kind: parsedAdd.kind,
      color: addColor === "auto" ? undefined : addColor,
      date: targetDate,
      start: chosenStart,
      duration: parsedAdd.isTask || parsedAdd.kind === "deadline" ? 0 : durMins,
      done: false,
      people: [],
      location: "",
      notes: "",
      steps: addSteps,
    };
    setItems([...items, created]);
    if (targetDate) setSelectedDate(targetDate);
    setAddOpen(false);
    notify(`Added "${created.title}"`, prev);
  }

  function openEdit(it: PlanItem) {
    setEditId(it.id);
    setEditTitle(it.title);
    setEditKind(it.kind);
    setEditColor(it.color || "auto");
    setEditDate(it.date || selectedDate);
    setEditTime(it.start != null ? minsToHHMM(it.start) : "10:00");
    setEditDur(String(it.duration || 45));
    setEditLoc(it.location);
    setEditNotes(it.notes);
    setEditSteps(it.steps.map((s) => ({ ...s })));
    setNewStep("");
  }

  function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editId) return;
    const prev = items;
    setItems(
      items.map((i) =>
        i.id === editId
          ? {
              ...i,
              title: editTitle.trim() || i.title,
              shortLabel: (editTitle.trim() || i.title).split(" ").slice(0, 2).join(" "),
              kind: editKind,
              color: editColor === "auto" ? undefined : editColor,
              date: editDate,
              start: editKind === "deadline" ? null : (hhmmToMins(editTime) ?? 600),
              duration: editKind === "deadline" ? 0 : Number(editDur) || 45,
              location: editLoc.trim(),
              notes: editNotes.trim(),
              steps: editSteps,
            }
          : i
      )
    );
    setEditId(null);
    notify("Saved", prev);
  }

  function deleteEdit() {
    if (!editId) return;
    const prev = items;
    setItems(items.filter((i) => i.id !== editId));
    setEditId(null);
    notify("Deleted", prev);
  }

  function moveToTasks() {
    if (!editId) return;
    const prev = items;
    setItems(items.map((i) => (i.id === editId ? { ...i, date: null, start: null } : i)));
    setEditId(null);
    notify("Moved to Tasks", prev);
  }

  function toggleDone(id: string) {
    const prev = items;
    const t = items.find((i) => i.id === id);
    setItems(items.map((i) => (i.id === id ? { ...i, done: !i.done } : i)));
    notify(t?.done ? "Reopened" : "Completed", prev);
  }

  function toggleInlineStep(itemId: string, stepId: string) {
    setItems(
      items.map((i) =>
        i.id === itemId
          ? { ...i, steps: i.steps.map((s) => (s.id === stepId ? { ...s, done: !s.done } : s)) }
          : i
      )
    );
  }

  function blockPrep(dl: PlanItem) {
    const prev = items;
    const prepDate = dl.date && diffDays(dl.date, todayISO) > 0 ? todayISO : (dl.date || todayISO);
    const start = findFreeSlot(items, prepDate, 60);
    setItems([
      ...items,
      {
        id: uid(),
        title: `Prep: ${dl.title}`,
        shortLabel: "Prep",
        kind: "work",
        date: prepDate,
        start,
        duration: 60,
        done: false,
        people: dl.people,
        location: "",
        notes: "",
        steps: [],
      },
    ]);
    setSelectedDate(prepDate);
    setView("today");
    notify(`Blocked 1 Hr at ${fmtTime(start)}`, prev);
  }

  function scheduleToday(id: string) {
    const prev = items;
    const t = items.find((i) => i.id === id);
    if (!t) return;
    const start = findFreeSlot(items, selectedDate, t.duration || 30);
    setItems(items.map((i) => (i.id === id ? { ...i, date: selectedDate, start } : i)));
    notify(`Scheduled at ${fmtTime(start)}`, prev);
  }

  function addInlineTask(e: React.FormEvent) {
    e.preventDefault();
    const title = inlineTask.trim();
    if (!title) return;
    const prev = items;
    const isDeadline = taskKindMode === "deadline";
    const targetDate = isDeadline || taskDateOn ? taskDateVal : null;
    setItems([
      ...items,
      {
        id: uid(),
        title,
        shortLabel: title.split(" ").slice(0, 2).join(" "),
        kind: isDeadline ? "deadline" : "work",
        date: targetDate,
        start: !isDeadline && targetDate ? findFreeSlot(items, targetDate, 30) : null,
        duration: isDeadline ? 0 : 30,
        done: false,
        people: [],
        location: "",
        notes: "",
        steps: taskStepsDraft,
      },
    ]);
    setInlineTask("");
    setTaskStepsDraft([]);
    setTaskStepInput("");
    setTaskDateOn(false);
    setTaskKindMode("task");
    setTaskComposerOpen(false);
    notify(isDeadline ? "Deadline added" : "Task added", prev);
  }

  // Single Source of Truth helper for ANY date
  function itemsForDate(iso: string): PlanItem[] {
    return items
      .filter((i) => i.date === iso)
      .sort((a, b) => {
        if (a.kind === "deadline" && b.kind !== "deadline") return 1;
        if (b.kind === "deadline" && a.kind !== "deadline") return -1;
        return (a.start ?? 9999) - (b.start ?? 9999);
      });
  }

  const dayDate = fromISO(selectedDate);
  const dayItems = useMemo(() => itemsForDate(selectedDate), [items, selectedDate]);
  const scheduledToday = dayItems.filter((i) => i.kind !== "deadline" && i.start != null);
  const deadlinesToday = dayItems.filter((i) => i.kind === "deadline");

  // Weekly activity bars (aligned with scheduled duration)
  const weekStart = mondayOf(selectedDate);
  const weekBars = useMemo(() => {
    return Array.from({ length: 7 }, (_, idx) => {
      const iso = addDays(weekStart, idx);
      const mins = items
        .filter((i) => i.date === iso && i.kind !== "deadline")
        .reduce((s, i) => s + i.duration, 0);
      return {
        iso,
        dow: fromISO(iso).toLocaleDateString("en-US", { weekday: "short" }).slice(0, 3),
        mins,
      };
    });
  }, [items, weekStart]);
  const maxBarMins = Math.max(120, ...weekBars.map((b) => b.mins));

  // Month Grid (busy ONLY if active/non-done items exist — matches Calendar Day Cards!)
  const monthCells = useMemo(() => {
    const y = monthCursor.getFullYear();
    const m = monthCursor.getMonth();
    const first = new Date(y, m, 1);
    const gridStart = new Date(y, m, 1 - first.getDay());
    return Array.from({ length: 35 }, (_, i) => {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const iso = toISO(d);
      const activeForDay = items.filter((x) => x.date === iso && !x.done);
      return {
        iso,
        day: pad(d.getDate()),
        outside: d.getMonth() !== m,
        busy: activeForDay.length > 0,
      };
    });
  }, [monthCursor, items]);

  const prevMonthName = new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1)
    .toLocaleDateString("en-US", { month: "short" })
    .toUpperCase();
  const curMonthName = monthCursor.toLocaleDateString("en-US", { month: "short" }).toUpperCase();
  const nextMonthName = new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1)
    .toLocaleDateString("en-US", { month: "short" })
    .toUpperCase();

  const dayStack = useMemo(() => Array.from({ length: 5 }, (_, i) => addDays(selectedDate, i)), [selectedDate]);

  // Single Source of Truth for Tasks & Completion
  const doneTotal = items.filter((i) => i.done).length;
  const pctDone = items.length ? Math.round((doneTotal / items.length) * 100) : 0;
  const deadlines = useMemo(
    () => items.filter((i) => i.kind === "deadline").sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999")),
    [items]
  );
  const unscheduled = useMemo(() => items.filter((i) => !i.date && !i.done), [items]);

  const stripDates = useMemo(
    () => Array.from({ length: 10 }, (_, i) => addDays(todayISO, i)),
    [todayISO]
  );

  const searchHits = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q && searchFilter === "none") return [];
    return items
      .filter((i) => {
        if (searchFilter === "today" && i.date !== selectedDate) return false;
        if (searchFilter === "deadline" && i.kind !== "deadline") return false;
        if (searchFilter === "task" && (i.date != null || i.done)) return false;
        return !q || i.title.toLowerCase().includes(q) || i.kind.includes(q);
      })
      .slice(0, 6);
  }, [items, searchQ, searchFilter, selectedDate]);

  const displayFirstName =
    userName.trim() ||
    (googleAccount?.name ? googleAccount.name.split(" ")[0] : "");

  return (
    <div className="stage">
      <div className="phone" style={{ "--accent": accentColor } as React.CSSProperties}>
        {/* Row 1: Profile + Greeting (Left) & Quick Actions (Right) */}
        <header className="topbar">
          <button
            type="button"
            className="profile-trigger"
            onClick={() => {
              setGcalError(null);
              setAccountOpen(true);
            }}
            aria-label={googleAccount ? `Google account (${googleAccount.email})` : "Profile & Google Calendar"}
          >
            <span className={`circle-btn ${googleAccount ? "is-connected" : ""}`}>
              {googleAccount ? (
                <>
                  {googleAccount.picture ? (
                    <img src={googleAccount.picture} alt="" className="account-avatar" />
                  ) : (
                    <span className="account-initials">
                      {accountInitials(googleAccount.name)}
                    </span>
                  )}
                  <span className="account-dot" aria-hidden="true" />
                </>
              ) : (
                <User size={16} strokeWidth={1.9} />
              )}
            </span>
            <span className="profile-text">
              <span className="profile-hello">
                {displayFirstName ? `Hello, ${displayFirstName}` : "Hello"}
              </span>
            </span>
          </button>

          <div className="top-circles">
            <button
              type="button"
              className="circle-btn"
              onClick={() => {
                setSearchQ("");
                setSearchFilter("none");
                setSearchOpen(true);
              }}
              aria-label="Search"
            >
              <Search size={16} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="circle-btn is-add"
              onClick={() => openAdd(view === "tasks" ? "task" : "meeting")}
              aria-label="Add new item"
            >
              <Plus size={18} strokeWidth={2.4} />
            </button>
          </div>
        </header>

        {/* Row 2: Filter Options between Profile and Date */}
        <nav className="filter-bar" aria-label="Views">
          {(["today", "calendar", "tasks"] as ViewId[]).map((v) => (
            <button
              key={v}
              type="button"
              className={`nav-pill ${view === v ? "active" : ""}`}
              onClick={() => setView(v)}
            >
              {v === "today" ? "Today" : v === "calendar" ? "Calendar" : "Tasks"}
            </button>
          ))}
        </nav>

        <main className="scroll-area" ref={scrollRef}>
          {/* SCREEN 1: TODAY */}
          {view === "today" && (
            <div className="screen">
              <section className="today-hero">
                <div className="hero-dow">{dayDate.toLocaleDateString("en-US", { weekday: "long" })}</div>
                <div className="hero-date-row">
                  <span className="hero-date-big mono">
                    {pad(dayDate.getDate())}.{pad(dayDate.getMonth() + 1)}
                  </span>
                  <span className="hero-month-big">
                    {dayDate.toLocaleDateString("en-US", { month: "short" }).toUpperCase()}
                  </span>
                </div>
              </section>

              <section className="white-sheet">
                <div className="sheet-section-head">
                  <h2 className="section-h">Schedule</h2>
                  {selectedDate !== todayISO && (
                    <button type="button" className="pill-link" onClick={() => setSelectedDate(todayISO)}>
                      Today
                    </button>
                  )}
                </div>

                {scheduledToday.length === 0 && deadlinesToday.length === 0 && (
                  <div className="empty-note">Nothing scheduled for this day.</div>
                )}

                {scheduledToday.map((ev) => {
                  const isOpen = expandedId === ev.id;
                  return (
                    <article
                      key={ev.id}
                      className={`ev-card kind-${ev.kind} ${ev.color && ev.color !== "auto" ? `tone-${ev.color}` : ""} ${ev.done ? "is-done" : ""}`}
                      onClick={() => setExpandedId(isOpen ? null : ev.id)}
                    >
                      <div className="ev-card-main">
                        <div className="ev-card-info">
                          <h3 className="ev-card-title">{ev.title}</h3>
                          <div className="ev-card-time">
                            {fmtTime(ev.start)} – {fmtTime((ev.start ?? 0) + ev.duration)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`ev-chk-btn ${ev.done ? "checked" : ""}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleDone(ev.id);
                          }}
                          aria-label="Toggle completed"
                        >
                          {ev.done && <Check size={14} strokeWidth={3} />}
                        </button>
                      </div>

                      {isOpen && (
                        <div className="ev-expand" onClick={(e) => e.stopPropagation()}>
                          {ev.notes && <p className="ev-expand-notes">{ev.notes}</p>}
                          {ev.steps.length > 0 && (
                            <div className="ev-expand-steps">
                              {ev.steps.map((s) => (
                                <label key={s.id} className={`ev-step-lbl ${s.done ? "done" : ""}`}>
                                  <input
                                    type="checkbox"
                                    checked={s.done}
                                    onChange={() => toggleInlineStep(ev.id, s.id)}
                                  />
                                  <span>{s.text}</span>
                                </label>
                              ))}
                            </div>
                          )}
                          <div className="ev-expand-foot">
                            <span className="ev-dur-pill">{fmtDur(ev.duration)}</span>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              {ev.people.length > 0 && (
                                <div className="avatar-stack" aria-hidden="true">
                                  {ev.people.slice(0, 2).map((init) => (
                                    <span key={init} className="avatar-dot">
                                      {init}
                                    </span>
                                  ))}
                                </div>
                              )}
                              <button type="button" className="pc-btn" onClick={() => openEdit(ev)}>
                                Edit
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}

                {deadlinesToday.map((dl) => {
                  const isOpen = expandedId === dl.id;
                  return (
                    <article
                      key={dl.id}
                      className={`ev-card kind-deadline ${dl.color && dl.color !== "auto" ? `tone-${dl.color}` : ""} ${dl.done ? "is-done" : ""}`}
                      onClick={() => setExpandedId(isOpen ? null : dl.id)}
                    >
                      <div className="ev-card-main">
                        <div className="ev-card-info">
                          <h3 className="ev-card-title">{dl.title}</h3>
                          <div className="ev-card-time">Due today</div>
                        </div>
                        <button
                          type="button"
                          className={`ev-chk-btn ${dl.done ? "checked" : ""}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleDone(dl.id);
                          }}
                          aria-label="Toggle deadline"
                        >
                          {dl.done && <Check size={14} strokeWidth={3} />}
                        </button>
                      </div>

                      {isOpen && (
                        <div className="ev-expand" onClick={(e) => e.stopPropagation()}>
                          {dl.notes && <p className="ev-expand-notes">{dl.notes}</p>}
                          {dl.steps.length > 0 && (
                            <div className="ev-expand-steps">
                              {dl.steps.map((s) => (
                                <label key={s.id} className={`ev-step-lbl ${s.done ? "done" : ""}`}>
                                  <input
                                    type="checkbox"
                                    checked={s.done}
                                    onChange={() => toggleInlineStep(dl.id, s.id)}
                                  />
                                  <span>{s.text}</span>
                                </label>
                              ))}
                            </div>
                          )}
                          <div className="ev-expand-foot">
                            {!dl.done ? (
                              <button type="button" className="ev-dur-pill" onClick={() => blockPrep(dl)}>
                                + Prep 1 Hr
                              </button>
                            ) : <span />}
                            <button type="button" className="pc-btn" onClick={() => openEdit(dl)}>
                              Edit
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}

                {dayItems.length === 0 && (
                  <div className="empty-note">Nothing scheduled. Tap + to add.</div>
                )}

                <div className="activity-card">
                  <div className="activity-head">
                    <div className="activity-title">Week</div>
                  </div>
                  <div className="activity-bars">
                    {weekBars.map((b) => {
                      const hPct = b.mins ? Math.max(24, Math.round((b.mins / maxBarMins) * 100)) : 20;
                      const isToday = b.iso === todayISO;
                      const isSel = b.iso === selectedDate;
                      return (
                        <button
                          key={b.iso}
                          type="button"
                          className="act-col"
                          onClick={() => setSelectedDate(b.iso)}
                          aria-label={`${b.dow} ${b.mins} minutes`}
                        >
                          <span
                            className={`act-bar ${isToday ? "is-solid" : isSel ? "is-lime" : ""}`}
                            style={{ height: `${hPct}%` }}
                          />
                          <span className={`act-day ${isToday ? "is-today" : ""}`}>{b.dow}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* SCREEN 2: CALENDAR (Single Source of Truth + Clean + Add Pill) */}
          {view === "calendar" && (
            <div className="screen cal-screen">
              <div className="month-scroller">
                <span className="month-side">{prevMonthName}</span>
                <div className="month-active-wrap">
                  <button
                    type="button"
                    className="month-arrow"
                    onClick={() =>
                      setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1))
                    }
                    aria-label="Previous month"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <span className="month-active">{curMonthName}</span>
                  <button
                    type="button"
                    className="month-arrow"
                    onClick={() =>
                      setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1))
                    }
                    aria-label="Next month"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
                <span className="month-side">{nextMonthName}</span>
              </div>

              <div className="month-grid-card">
                <div className="mg-dow">
                  {["S", "M", "T", "W", "T", "F", "S"].map((d, idx) => (
                    <span key={idx}>{d}</span>
                  ))}
                </div>
                <div className="mg-cells">
                  {monthCells.map((c) => (
                    <button
                      key={c.iso}
                      type="button"
                      className={`mg-cell ${c.outside ? "is-outside" : ""} ${c.busy ? "has-busy" : ""} ${c.iso === todayISO ? "is-today" : ""} ${c.iso === selectedDate ? "is-selected" : ""}`}
                      onClick={() => setSelectedDate(c.iso)}
                    >
                      {c.day}
                    </button>
                  ))}
                </div>
              </div>

              <div className="day-blocks">
                {dayStack.map((iso, idx) => {
                  const d = fromISO(iso);
                  const allForDay = itemsForDate(iso);
                  const activeCount = allForDay.filter((x) => !x.done).length;

                  return (
                    <article key={iso} className={`day-block tone-${idx % 5}`}>
                      <button
                        type="button"
                        className="db-left"
                        onClick={() => {
                          setSelectedDate(iso);
                          setView("today");
                        }}
                      >
                        <span className="db-dow">
                          {d.toLocaleDateString("en-US", { weekday: "short" })}
                        </span>
                        <span className="db-num mono">{pad(d.getDate())}</span>
                        <span className="db-mon">
                          {d.toLocaleDateString("en-US", { month: "short" }).toUpperCase()}
                        </span>
                      </button>

                      <div className="db-right">
                        <div className="db-right-head">
                          <span className="db-count">
                            {activeCount > 0 ? `${activeCount} active` : "Open"}
                          </span>
                          <button
                            type="button"
                            className="db-add-btn"
                            onClick={() => openAdd("meeting", iso)}
                            aria-label={`Add item on ${fmtShort(iso)}`}
                          >
                            <Plus size={13} strokeWidth={2.5} />
                            <span>Add</span>
                          </button>
                        </div>

                        <div className="db-items">
                          {allForDay.length === 0 ? (
                            <span className="db-empty">No items</span>
                          ) : (
                            allForDay.map((ev) => (
                              <button
                                key={ev.id}
                                type="button"
                                className={`db-item-row ${ev.kind === "deadline" ? "is-due" : ""} ${ev.color && ev.color !== "auto" ? `tone-${ev.color}` : ""} ${ev.done ? "is-done" : ""}`}
                                onClick={() => openEdit(ev)}
                              >
                                <span className="db-item-title">{ev.title}</span>
                                <span className="db-item-time">
                                  {ev.kind === "deadline" ? "Due" : fmtTime(ev.start)}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* SCREEN 3: TASKS & DEADLINES */}
          {view === "tasks" && (
            <div className="screen tasks-screen">
              {/* Top Add Task / Deadline / To-do Composer */}
              <form className="task-composer" onSubmit={addInlineTask}>
                <div className="task-composer-top">
                  <input
                    type="text"
                    value={inlineTask}
                    onFocus={() => setTaskComposerOpen(true)}
                    onChange={(e) => setInlineTask(e.target.value)}
                    placeholder="Add a task or deadline…"
                  />
                  <button type="submit">Add</button>
                </div>

                {(taskComposerOpen || inlineTask.trim().length > 0) && (
                  <div className="task-composer-opts">
                    <div className="seg-row">
                      <button
                        type="button"
                        className={`seg-opt ${taskKindMode === "task" ? "active" : ""}`}
                        onClick={() => setTaskKindMode("task")}
                      >
                        Task
                      </button>
                      <button
                        type="button"
                        className={`seg-opt ${taskKindMode === "deadline" ? "active" : ""}`}
                        onClick={() => setTaskKindMode("deadline")}
                      >
                        Deadline
                      </button>
                      <button
                        type="button"
                        className={`seg-opt ${taskDateOn || taskKindMode === "deadline" ? "active" : ""}`}
                        onClick={() => {
                          if (taskKindMode === "task") setTaskDateOn((v) => !v);
                        }}
                      >
                        {taskKindMode === "deadline" || taskDateOn ? fmtShort(taskDateVal) : "+ Date"}
                      </button>
                    </div>

                    {(taskKindMode === "deadline" || taskDateOn) && (
                      <div className="day-strip">
                        {stripDates.slice(0, 7).map((iso) => {
                          const d = fromISO(iso);
                          return (
                            <button
                              key={iso}
                              type="button"
                              className={`day-pill ${taskDateVal === iso ? "active" : ""}`}
                              onClick={() => setTaskDateVal(iso)}
                            >
                              <span className="day-pill-dow">
                                {d.toLocaleDateString("en-US", { weekday: "short" })}
                              </span>
                              <span className="day-pill-num">{pad(d.getDate())}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {taskStepsDraft.map((s) => (
                      <div key={s.id} className="task-step-draft">
                        <span>{s.text}</span>
                        <button
                          type="button"
                          onClick={() => setTaskStepsDraft(taskStepsDraft.filter((x) => x.id !== s.id))}
                          aria-label="Remove step"
                        >
                          ×
                        </button>
                      </div>
                    ))}

                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="text"
                        className="sheet-input"
                        style={{ padding: "7px 10px", fontSize: 13 }}
                        value={taskStepInput}
                        onChange={(e) => setTaskStepInput(e.target.value)}
                        placeholder="Add to-do item…"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (!taskStepInput.trim()) return;
                            setTaskStepsDraft([
                              ...taskStepsDraft,
                              { id: uid(), text: taskStepInput.trim(), done: false },
                            ]);
                            setTaskStepInput("");
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="btn-soft-lg"
                        style={{ height: 34, padding: "0 12px", fontSize: 12 }}
                        onClick={() => {
                          if (!taskStepInput.trim()) return;
                          setTaskStepsDraft([
                            ...taskStepsDraft,
                            { id: uid(), text: taskStepInput.trim(), done: false },
                          ]);
                          setTaskStepInput("");
                        }}
                      >
                        + Step
                      </button>
                    </div>
                  </div>
                )}
              </form>

              <div className="goal-card">
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
                  <span className="goal-lbl">Completion</span>
                  <span className="goal-big">{pctDone}%</span>
                </div>
                <div className="goal-hatch-bar" aria-hidden="true">
                  <div className="goal-hatch-fill" style={{ width: `${pctDone}%` }} />
                </div>
              </div>

              <div className="sheet-section-head">
                <h2 className="section-h">Deadlines</h2>
              </div>

              {deadlines.map((dl) => {
                const delta = Math.max(0, diffDays(dl.date || todayISO, todayISO));
                const tone = dl.color && dl.color !== "auto"
                  ? `tone-${dl.color}`
                  : dl.done
                    ? "tone-white"
                    : delta <= 2
                      ? "tone-lime"
                      : "tone-sage";
                const isOpen = expandedId === dl.id;
                const stepsDone = dl.steps.filter((s) => s.done).length;
                return (
                  <article
                    key={dl.id}
                    className={`task-card ${tone} ${dl.done ? "is-done" : ""}`}
                    onClick={() => setExpandedId(isOpen ? null : dl.id)}
                  >
                    <div className="tc-main">
                      <div className="tc-title-wrap">
                        <span className="tc-title">{dl.title}</span>
                      </div>
                      <div className="tc-right">
                        {dl.steps.length > 0 && (
                          <span className="tc-badge">{stepsDone}/{dl.steps.length}</span>
                        )}
                        <span className="tc-badge">{delta === 0 ? "Today" : `${delta}d`}</span>
                        <button
                          type="button"
                          className={`tc-chk ${dl.done ? "checked" : ""}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleDone(dl.id);
                          }}
                          aria-label={dl.done ? "Undo complete" : "Complete deadline"}
                        >
                          {dl.done && <Check size={13} strokeWidth={3} />}
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="tc-expand" onClick={(e) => e.stopPropagation()}>
                        {dl.steps.length > 0 && (
                          <div className="ev-steps">
                            {dl.steps.map((s) => (
                              <label key={s.id} className={`ev-step ${s.done ? "done" : ""}`}>
                                <input
                                  type="checkbox"
                                  checked={s.done}
                                  onChange={() => toggleInlineStep(dl.id, s.id)}
                                />
                                <span>{s.text}</span>
                              </label>
                            ))}
                          </div>
                        )}
                        <div className="tc-actions">
                          <button type="button" className="tc-btn" onClick={() => toggleDone(dl.id)}>
                            <Check size={12} />
                            <span>{dl.done ? "Undo" : "Complete"}</span>
                          </button>
                          {!dl.done && (
                            <button type="button" className="tc-btn" onClick={() => blockPrep(dl)}>
                              + Prep
                            </button>
                          )}
                          <button type="button" className="tc-btn" onClick={() => openEdit(dl)}>
                            Edit
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}

              <div className="sheet-section-head" style={{ marginTop: 4 }}>
                <h2 className="section-h">Inbox</h2>
              </div>

              {unscheduled.map((t) => {
                const isOpen = expandedId === t.id;
                const stepsDone = t.steps.filter((s) => s.done).length;
                const tone = t.color && t.color !== "auto" ? `tone-${t.color}` : "tone-white";
                return (
                  <article
                    key={t.id}
                    className={`task-card ${tone}`}
                    onClick={() => setExpandedId(isOpen ? null : t.id)}
                  >
                    <div className="tc-main">
                      <div className="tc-title-wrap">
                        <span className="tc-title">{t.title}</span>
                      </div>
                      <div className="tc-right">
                        {t.steps.length > 0 && (
                          <span className="tc-badge">{stepsDone}/{t.steps.length}</span>
                        )}
                        <span className="tc-badge">{fmtDur(t.duration || 30)}</span>
                        <button
                          type="button"
                          className={`tc-chk ${t.done ? "checked" : ""}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleDone(t.id);
                          }}
                          aria-label="Complete task"
                        >
                          {t.done && <Check size={13} strokeWidth={3} />}
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="tc-expand" onClick={(e) => e.stopPropagation()}>
                        {t.steps.length > 0 && (
                          <div className="ev-steps">
                            {t.steps.map((s) => (
                              <label key={s.id} className={`ev-step ${s.done ? "done" : ""}`}>
                                <input
                                  type="checkbox"
                                  checked={s.done}
                                  onChange={() => toggleInlineStep(t.id, s.id)}
                                />
                                <span>{s.text}</span>
                              </label>
                            ))}
                          </div>
                        )}
                        <div className="tc-actions">
                          <button type="button" className="tc-btn" onClick={() => toggleDone(t.id)}>
                            <Check size={12} />
                            <span>Complete</span>
                          </button>
                          <button type="button" className="tc-btn" onClick={() => scheduleToday(t.id)}>
                            Move to Today
                          </button>
                          <button type="button" className="tc-btn" onClick={() => openEdit(t)}>
                            Edit
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </main>

        {/* Interactive 3-Step Skippable Onboarding */}
        {onboardOpen && (
          <div className="onboard" role="dialog" aria-modal="true" aria-label="Welcome">
            <div className="ob-top">
              <div className="ob-dots" aria-hidden="true">
                {[0, 1, 2].map((idx) => (
                  <span key={idx} className={`ob-dot ${obStep === idx ? "active" : ""}`} />
                ))}
              </div>
              <button type="button" className="ob-skip" onClick={finishOnboarding}>
                Skip
              </button>
            </div>

            {obStep === 0 && (
              <div className="ob-center">
                <div className="ob-visual">
                  <div className="ob-swatch s-work">
                    <span>Work</span>
                    <span className="mono">Focus blocks</span>
                  </div>
                  <div className="ob-swatch s-meet">
                    <span>Meetings</span>
                    <span className="mono">Calls &amp; syncs</span>
                  </div>
                  <div className="ob-swatch s-due">
                    <span>Deadlines</span>
                    <span className="mono">Priority dates</span>
                  </div>
                </div>
                <h1 className="ob-title">One calm place for your day.</h1>
                <p className="ob-desc">
                  Work, meetings, and deadlines organized by color — without crowded grid lines.
                </p>
              </div>
            )}

            {obStep === 1 && (
              <div className="ob-center">
                <div className="ob-visual">
                  <button
                    type="button"
                    className="ev-card kind-meeting"
                    style={{ width: "100%", textAlign: "left" }}
                    onClick={() => setObDemoOpen((o) => !o)}
                  >
                    <div className="ev-card-main">
                      <div className="ev-card-info">
                        <div className="ev-card-title">Product Meeting</div>
                        <div className="ev-card-time">3:00 PM – 3:30 PM</div>
                      </div>
                      <span className="ev-chk-btn" />
                    </div>
                    {obDemoOpen && (
                      <div className="ev-expand">
                        <p className="ev-expand-notes">Notes, checklist steps, and Edit appear right here when tapped.</p>
                      </div>
                    )}
                  </button>
                </div>
                <h1 className="ob-title">Try tapping the card above.</h1>
                <p className="ob-desc">
                  Everything stays quiet until you tap it. Use Calendar to plan your week and + to add quickly.
                </p>
              </div>
            )}

            {obStep === 2 && (
              <div className="ob-center">
                <h1 className="ob-title">Make it yours.</h1>
                <p className="ob-desc">
                  Add your first name for a personal greeting, or connect your Gmail to pull in Google Calendar.
                </p>
                <input
                  className="ob-name-input"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="Your name (optional)"
                  autoFocus
                />
                <button
                  type="button"
                  className="ob-gcal-link"
                  onClick={() => {
                    finishOnboarding();
                    setGcalError(null);
                    setAccountOpen(true);
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
                    <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24z" />
                    <path fill="#FBBC05" d="M5.2 14.2c-.2-.7-.4-1.4-.4-2.2s.2-1.5.4-2.2V6.7H1.2C.4 8.3 0 10.1 0 12s.4 3.7 1.2 5.3l4-3.1z" />
                    <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.7l4 3.1c1-2.9 3.7-5 6.8-5z" />
                  </svg>
                  <span>{googleAccount ? `Connected: ${googleAccount.email}` : "Connect Google Calendar"}</span>
                </button>
              </div>
            )}

            <div className="ob-foot">
              {obStep > 0 && (
                <button type="button" className="ob-back" onClick={() => setObStep((s) => s - 1)}>
                  Back
                </button>
              )}
              <button
                type="button"
                className="ob-next"
                onClick={() => (obStep < 2 ? setObStep((s) => s + 1) : finishOnboarding())}
              >
                {obStep < 2 ? "Continue" : "Get started"}
              </button>
            </div>
          </div>
        )}

        {/* Bottom Sheet: New Item (with Quick-Time Chips!) */}
        <BottomSheet
          open={addOpen}
          title="New item"
          onClose={() => setAddOpen(false)}
          footer={
            <div className="foot-grid">
              <button type="button" className="btn-soft-lg" onClick={() => setAddOpen(false)}>
                Cancel
              </button>
              <button type="submit" form="addForm" className="btn-primary-lg">
                Add
              </button>
            </div>
          }
        >
          <form id="addForm" onSubmit={submitAdd} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input
              autoFocus
              className="sheet-input"
              value={addRaw}
              onChange={(e) => setAddRaw(e.target.value)}
              placeholder="Client sync tomorrow 2pm 45m"
              required
            />
            <div className="seg-row">
              {(["meeting", "work", "deadline", "task"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`seg-opt ${addKind === k ? "active" : ""}`}
                  onClick={() => setAddKind(k)}
                >
                  {k[0].toUpperCase() + k.slice(1)}
                </button>
              ))}
            </div>
            {addKind !== "task" && (
              <div className="day-strip">
                {stripDates.map((iso) => {
                  const d = fromISO(iso);
                  return (
                    <button
                      key={iso}
                      type="button"
                      className={`day-pill ${addDate === iso ? "active" : ""}`}
                      onClick={() => setAddDate(iso)}
                    >
                      <span className="day-pill-dow">
                        {d.toLocaleDateString("en-US", { weekday: "short" })}
                      </span>
                      <span className="day-pill-num">{pad(d.getDate())}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {(addKind === "meeting" || addKind === "work") && (() => {
              const curMins = hhmmToMins(addTime) ?? 600;
              const h24 = Math.floor(curMins / 60);
              const mins = curMins % 60;
              const isPM = h24 >= 12;
              const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div className="time-wheel">
                    <div className="tw-group">
                      <button type="button" className="tw-step" onClick={() => stepAddTime(-60)} aria-label="Minus 1 hour">−</button>
                      <span className="tw-val">{pad(h12)}</span>
                      <button type="button" className="tw-step" onClick={() => stepAddTime(60)} aria-label="Plus 1 hour">+</button>
                      <span className="tw-colon">:</span>
                      <button type="button" className="tw-step" onClick={() => stepAddTime(-15)} aria-label="Minus 15 minutes">−</button>
                      <span className="tw-val">{pad(mins)}</span>
                      <button type="button" className="tw-step" onClick={() => stepAddTime(15)} aria-label="Plus 15 minutes">+</button>
                    </div>
                    <div className="tw-ampm">
                      <button
                        type="button"
                        className={!isPM ? "active" : ""}
                        onClick={() => { if (isPM) stepAddTime(-720); }}
                      >
                        AM
                      </button>
                      <button
                        type="button"
                        className={isPM ? "active" : ""}
                        onClick={() => { if (!isPM) stepAddTime(720); }}
                      >
                        PM
                      </button>
                    </div>
                  </div>
                  <div className="grid-2">
                    <button
                      type="button"
                      className={`seg-opt ${addAutoTime ? "active" : ""}`}
                      onClick={() => setAddAutoTime((v) => !v)}
                    >
                      {addAutoTime ? "Auto free slot" : "Custom time"}
                    </button>
                    <select
                      className="sheet-input"
                      style={{ padding: "8px 12px" }}
                      value={addDur}
                      onChange={(e) => setAddDur(e.target.value)}
                      aria-label="Duration"
                    >
                      <option value="15">15 Min</option>
                      <option value="25">25 Min</option>
                      <option value="30">30 Min</option>
                      <option value="45">45 Min</option>
                      <option value="60">1 Hr</option>
                      <option value="90">1h 30m</option>
                      <option value="120">2 Hr</option>
                    </select>
                  </div>
                </div>
              );
            })()}
            {(addKind === "task" || addKind === "deadline") && (
              <div className="steps-wrap">
                {addSteps.map((s) => (
                  <div key={s.id} className="task-step-draft">
                    <span>{s.text}</span>
                    <button
                      type="button"
                      onClick={() => setAddSteps(addSteps.filter((x) => x.id !== s.id))}
                      aria-label="Remove step"
                    >
                      ×
                    </button>
                  </div>
                ))}
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    className="sheet-input"
                    style={{ padding: "8px 12px", fontSize: 13 }}
                    value={addStepDraft}
                    onChange={(e) => setAddStepDraft(e.target.value)}
                    placeholder="Add to-do item…"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (!addStepDraft.trim()) return;
                        setAddSteps([...addSteps, { id: uid(), text: addStepDraft.trim(), done: false }]);
                        setAddStepDraft("");
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn-soft-lg"
                    style={{ height: 38, padding: "0 12px", fontSize: 12 }}
                    onClick={() => {
                      if (!addStepDraft.trim()) return;
                      setAddSteps([...addSteps, { id: uid(), text: addStepDraft.trim(), done: false }]);
                      setAddStepDraft("");
                    }}
                  >
                    + Step
                  </button>
                </div>
              </div>
            )}
            <div className="color-row">
              <span className="color-row-label">Card color</span>
              <div className="color-swatches">
                {CARD_COLOR_OPTIONS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`color-swatch ${addColor === c.id ? "active" : ""}`}
                    style={{ background: c.hex }}
                    onClick={() => setAddColor(c.id)}
                    aria-label={c.label}
                    title={c.label}
                  />
                ))}
              </div>
            </div>
          </form>
        </BottomSheet>

        {/* Bottom Sheet: Edit Item */}
        <BottomSheet
          open={Boolean(editId)}
          title="Edit"
          onClose={() => setEditId(null)}
          footer={
            <div className="foot-split">
              <button type="button" className="btn-danger-txt" onClick={deleteEdit}>
                <Trash2 size={15} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                Delete
              </button>
              <div style={{ display: "flex", gap: 8 }}>
                {editKind !== "deadline" && (
                  <button type="button" className="btn-soft-lg" onClick={moveToTasks}>
                    To Tasks
                  </button>
                )}
                <button type="submit" form="editForm" className="btn-primary-lg">
                  Save
                </button>
              </div>
            </div>
          }
        >
          <form id="editForm" onSubmit={saveEdit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input
              className="sheet-input"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Title"
              required
            />
            <div className="seg-row">
              {(["meeting", "work", "deadline"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`seg-opt ${editKind === k ? "active" : ""}`}
                  onClick={() => setEditKind(k)}
                >
                  {k[0].toUpperCase() + k.slice(1)}
                </button>
              ))}
            </div>
            <div className="color-row">
              <span className="color-row-label">Card color</span>
              <div className="color-swatches">
                {CARD_COLOR_OPTIONS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`color-swatch ${editColor === c.id ? "active" : ""}`}
                    style={{ background: c.hex }}
                    onClick={() => setEditColor(c.id)}
                    aria-label={c.label}
                    title={c.label}
                  />
                ))}
              </div>
            </div>
            <div className="grid-2">
              <label className="field">
                <span>Date</span>
                <input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} required />
              </label>
              {editKind !== "deadline" && (
                <label className="field">
                  <span>Start</span>
                  <input type="time" value={editTime} onChange={(e) => setEditTime(e.target.value)} step={900} />
                </label>
              )}
            </div>
            {editKind !== "deadline" && (
              <div className="grid-2">
                <label className="field">
                  <span>Duration</span>
                  <select value={editDur} onChange={(e) => setEditDur(e.target.value)}>
                    <option value="15">15 Min</option>
                    <option value="25">25 Min</option>
                    <option value="30">30 Min</option>
                    <option value="45">45 Min</option>
                    <option value="60">1 Hr</option>
                    <option value="90">1h 30m</option>
                    <option value="120">2 Hr</option>
                  </select>
                </label>
                <label className="field">
                  <span>Location</span>
                  <input type="text" value={editLoc} onChange={(e) => setEditLoc(e.target.value)} placeholder="Optional" />
                </label>
              </div>
            )}
            <label className="field">
              <span>Notes</span>
              <textarea rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} placeholder="Optional context…" />
            </label>
            <div className="steps-wrap">
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--ink-muted)" }}>
                <span>Steps</span>
                <span className="mono">
                  {editSteps.filter((s) => s.done).length}/{editSteps.length}
                </span>
              </div>
              {editSteps.map((s) => (
                <div key={s.id} className={`step-row ${s.done ? "done" : ""}`}>
                  <label>
                    <input
                      type="checkbox"
                      checked={s.done}
                      onChange={() =>
                        setEditSteps(editSteps.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))
                      }
                    />
                    <span>{s.text}</span>
                  </label>
                  <button
                    type="button"
                    style={{ color: "var(--ink-muted)", padding: "2px 6px" }}
                    onClick={() => setEditSteps(editSteps.filter((x) => x.id !== s.id))}
                    aria-label="Remove step"
                  >
                    ×
                  </button>
                </div>
              ))}
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="sheet-input"
                  style={{ padding: "8px 12px" }}
                  value={newStep}
                  onChange={(e) => setNewStep(e.target.value)}
                  placeholder="Add step…"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (!newStep.trim()) return;
                      setEditSteps([...editSteps, { id: uid(), text: newStep.trim(), done: false }]);
                      setNewStep("");
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-soft-lg"
                  style={{ height: 40 }}
                  onClick={() => {
                    if (!newStep.trim()) return;
                    setEditSteps([...editSteps, { id: uid(), text: newStep.trim(), done: false }]);
                    setNewStep("");
                  }}
                >
                  Add
                </button>
              </div>
            </div>
          </form>
        </BottomSheet>

        {/* Bottom Sheet: Search */}
        <BottomSheet open={searchOpen} title="Search" onClose={() => setSearchOpen(false)}>
          <input
            autoFocus
            type="search"
            className="sheet-input"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Search events or tasks…"
          />
          <div className="search-chips">
            {(["today", "deadline", "task"] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={`time-chip ${searchFilter === f ? "active" : ""}`}
                onClick={() => setSearchFilter(searchFilter === f ? "none" : f)}
              >
                {f === "today" ? "Today" : f === "deadline" ? "Deadlines" : "Inbox"}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {!searchQ.trim() && searchFilter === "none" ? (
              <div className="empty-note">Type a keyword or pick a filter.</div>
            ) : searchHits.length === 0 ? (
              <div className="empty-note">No matches.</div>
            ) : (
              searchHits.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  className="search-row"
                  onClick={() => {
                    setSearchOpen(false);
                    if (it.date) setSelectedDate(it.date);
                    openEdit(it);
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <span className={`search-dot k-${it.kind}`} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.title}</span>
                  </span>
                  <span className="mono" style={{ fontSize: 12, color: "var(--ink-muted)", flexShrink: 0 }}>
                    {it.date ? fmtShort(it.date) : "Inbox"}
                  </span>
                </button>
              ))
            )}
          </div>
        </BottomSheet>

        {/* Bottom Sheet: Google Account & Calendar Sync */}
        <BottomSheet
          open={accountOpen}
          title="Google Calendar"
          onClose={() => setAccountOpen(false)}
          footer={
            googleAccount ? (
              <div className="foot-grid">
                <button type="button" className="btn-soft-lg" onClick={handleGoogleDisconnect}>
                  Disconnect
                </button>
                <button
                  type="button"
                  className="btn-primary-lg"
                  onClick={handleGoogleSync}
                  disabled={gcalBusy}
                  style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}
                >
                  <RefreshCw size={15} />
                  <span>{gcalBusy ? "Syncing…" : "Sync now"}</span>
                </button>
              </div>
            ) : undefined
          }
        >
          {googleAccount ? (
            <div className="gcal-card">
              <div className="gcal-profile">
                <div className="gcal-avatar-lg">
                  {googleAccount.picture ? (
                    <img src={googleAccount.picture} alt="" />
                  ) : (
                    <span>{accountInitials(googleAccount.name)}</span>
                  )}
                </div>
                <div className="gcal-profile-meta">
                  <div className="gcal-name">{googleAccount.name}</div>
                  <div className="gcal-email">{googleAccount.email}</div>
                </div>
                <span className="gcal-status-pill">
                  {googleAccount.mode === "demo" ? "Preview" : "Connected"}
                </span>
              </div>

              <div className="gcal-stats">
                <span>
                  Synced events:{" "}
                  <strong className="mono">{items.filter((i) => i.source === "google").length}</strong>
                </span>
                <span className="mono">Updated {formatSyncTime(googleAccount.lastSyncedAt)}</span>
              </div>

              {gcalError && <div className="gcal-error">{gcalError}</div>}
            </div>
          ) : (
            <div className="gcal-card">
              <p className="gcal-copy">
                Sign in with your Gmail account to import your Google Calendar meetings and deadlines into Today and Calendar.
              </p>

              <button
                type="button"
                className="gcal-google-btn"
                onClick={handleGoogleConnect}
                disabled={gcalBusy}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
                  <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24z" />
                  <path fill="#FBBC05" d="M5.2 14.2c-.2-.7-.4-1.4-.4-2.2s.2-1.5.4-2.2V6.7H1.2C.4 8.3 0 10.1 0 12s.4 3.7 1.2 5.3l4-3.1z" />
                  <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.7l4 3.1c1-2.9 3.7-5 6.8-5z" />
                </svg>
                <span>{gcalBusy ? "Connecting…" : "Continue with Google"}</span>
              </button>

              <button type="button" className="gcal-demo-btn" onClick={handleGoogleDemo}>
                Preview with sample Gmail
              </button>

              {gcalError && <div className="gcal-error">{gcalError}</div>}
            </div>
          )}
          <div className="color-row" style={{ paddingTop: 6 }}>
            <span className="color-row-label">App accent color</span>
            <div className="color-swatches">
              {ACCENT_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`color-swatch ${accentColor === t.hex ? "active" : ""}`}
                  style={{ background: t.hex }}
                  onClick={() => {
                    setAccentColor(t.hex);
                    localStorage.setItem("planner_accent_theme", t.hex);
                  }}
                  aria-label={t.label}
                  title={t.label}
                />
              ))}
            </div>
          </div>
          <button
            type="button"
            className="gcal-config-toggle"
            style={{ marginTop: 4 }}
            onClick={() => {
              setAccountOpen(false);
              setObStep(0);
              setObDemoOpen(false);
              setOnboardOpen(true);
            }}
          >
            Replay App Guide
          </button>
        </BottomSheet>

        {/* Undo Toast */}
        {toastMsg && (
          <div className="toast" role="status" aria-live="polite">
            <span>{toastMsg}</span>
            {undoRef.current && (
              <button type="button" className="toast-undo" onClick={handleUndo}>
                Undo
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
