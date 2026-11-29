// Calendar words and date grids, shared by the server and the browser.
import { addDays } from "./dates";

export const EVENT_KINDS = ["SITE_VISIT", "SIGNING", "MEETING", "OTHER"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export const EVENT_KIND_LABEL: Record<EventKind, string> = {
  SITE_VISIT: "Site visit",
  SIGNING: "Signing",
  MEETING: "Meeting",
  OTHER: "Other",
};

/** What shows on the calendar. Only EVENT items are added by people; the rest come from the records. */
export const LAYERS = [
  ["EVENT", "Events"],
  ["PAYMENT_DUE", "Payments due"],
  ["RESERVATION_ENDS", "Reservations ending"],
  ["FOLLOW_UP", "Follow-ups"],
  ["COMMISSION", "Commissions"],
] as const;
export type Layer = (typeof LAYERS)[number][0];

export type EventData = {
  id: string;
  kind: EventKind;
  title: string;
  day: string;
  startTime: string | null;
  endTime: string | null;
  place: string | null;
  notes: string | null;
  agentId: string | null;
  agentName: string | null;
  forEveryone: boolean;
  inquiryId: string | null;
  inquiryName: string | null;
  lotId: string | null;
  lotCode: string | null;
  cancelled: boolean;
  createdBy: string | null;
  createdById: string | null;
};

export type CalendarItem = {
  id: string;
  layer: Layer;
  day: string; // YYYY-MM-DD, Manila
  time: string | null; // "14:30", or null for all day
  title: string;
  detail: string | null;
  href: string | null;
  /** Past its date and not done: shown in cherry. */
  late?: boolean;
  /** Finished (a paid commission): shown quietly. */
  done?: boolean;
  event?: EventData;
};

/** "14:30" → "2:30 PM" */
export function formatTime(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function formatTimeRange(start: string | null, end: string | null): string {
  if (!start) return "All day";
  return end ? `${formatTime(start)} – ${formatTime(end)}` : formatTime(start);
}

/** "2026-11" from "2026-11-29"; validates "?month=" from the address. */
export function readMonth(value: unknown, today: string): string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7);
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-PH", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** The weeks shown for a month, Sunday first, padded with days of the months around it. */
export function monthGrid(month: string): string[][] {
  const first = `${month}-01`;
  const weekday = new Date(`${first}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  let day = addDays(first, -weekday);
  const weeks: string[][] = [];
  do {
    const week: string[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(day);
      day = addDays(day, 1);
    }
    weeks.push(week);
  } while (day.slice(0, 7) === month);
  return weeks;
}

const ORDER: Record<Layer, number> = { EVENT: 0, RESERVATION_ENDS: 1, PAYMENT_DUE: 2, FOLLOW_UP: 3, COMMISSION: 4 };

/** Day, then timed items by time (all-day first), then by kind. */
export function sortItems(items: CalendarItem[]): CalendarItem[] {
  return [...items].sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      (a.time ?? "").localeCompare(b.time ?? "") ||
      ORDER[a.layer] - ORDER[b.layer] ||
      a.title.localeCompare(b.title),
  );
}
