// Calendar days in Manila, as "YYYY-MM-DD" strings. Follow-ups are days, not moments,
// so they're compared as text: "2026-11-30" < "2026-12-01".

const TIME_ZONE = "Asia/Manila";

/** Today in Manila, e.g. "2026-11-29". Work it out on the server and pass it down. */
export function todayInManila(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: TIME_ZONE }); // en-CA writes YYYY-MM-DD
}

/** The hour (0–23) in Manila right now. */
export function hourInManila(now = new Date()): number {
  return Number(now.toLocaleString("en-US", { timeZone: TIME_ZONE, hour: "numeric", hourCycle: "h23" }));
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const utc = (day: string) => {
    const [y, m, d] = day.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** "Sat, Nov 28" this year; "Sat, Jan 9, 2027" in any other year, so a long schedule can't be misread. */
export function formatDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const thisYear = Number(todayInManila().slice(0, 4));
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(y === thisYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  });
}

/** "Nov 28, 2026": for reports and printouts, where the year matters. */
export function formatDayWithYear(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "Today", "Tomorrow", "In 3 days", "Yesterday", "3 days late", or the date. */
export function describeFollowUp(day: string, today: string): { text: string; late: boolean; due: boolean } {
  const n = daysBetween(today, day);
  if (n === 0) return { text: "Today", late: false, due: true };
  if (n === 1) return { text: "Tomorrow", late: false, due: false };
  if (n > 1 && n <= 6) return { text: `In ${n} days`, late: false, due: false };
  if (n === -1) return { text: "Yesterday", late: true, due: true };
  if (n < -1) return { text: `${-n} days late`, late: true, due: true };
  return { text: formatDay(day), late: false, due: false };
}

/** Midnight in Manila on that day, for timestamp columns. */
export function dayToDate(day: string): Date {
  return new Date(`${day}T00:00:00+08:00`);
}

/** The Manila calendar day of a moment. */
export function dateToDay(d: Date): string {
  return todayInManila(d);
}
