/**
 * Tasks: a to-do with an optional due time and a reminder. Reminders are set
 * relative to the due time (or at a chosen time when there's no due time).
 * Dates are compared as UK calendar days.
 */

import { londonOffset, ukDate } from "./schedule";

export const REMINDER_OPTIONS = [
  { key: "none", label: "No reminder", minutes: null },
  { key: "at_due", label: "At the due time", minutes: 0 },
  { key: "15m", label: "15 minutes before", minutes: 15 },
  { key: "1h", label: "1 hour before", minutes: 60 },
  { key: "1d", label: "1 day before", minutes: 24 * 60 },
  { key: "custom", label: "At a time I choose", minutes: null },
] as const;
export type ReminderKey = (typeof REMINDER_OPTIONS)[number]["key"];

/**
 * When to remind: before the due time by the chosen amount, or at the custom
 * time. A reminder needs a time to hang off; one already in the past still
 * counts (it goes out at the next check).
 */
export function reminderAt(o: { dueAt: Date | null; reminder: ReminderKey; customAt?: Date | null }): { ok: true; at: Date | null } | { ok: false; error: string } {
  if (o.reminder === "none") return { ok: true, at: null };
  if (o.reminder === "custom") return o.customAt ? { ok: true, at: o.customAt } : { ok: false, error: "Choose when to be reminded." };
  if (!o.dueAt) return { ok: false, error: "Set a due date and time for the reminder, or choose a time for it." };
  const minutes = REMINDER_OPTIONS.find((r) => r.key === o.reminder)!.minutes!;
  return { ok: true, at: new Date(o.dueAt.getTime() - minutes * 60_000) };
}

/** Which reminder option matches a saved task (for editing). */
export function reminderKeyFor(dueAt: Date | null, remindAt: Date | null): ReminderKey {
  if (!remindAt) return "none";
  if (dueAt) {
    const before = Math.round((dueAt.getTime() - remindAt.getTime()) / 60_000);
    const match = REMINDER_OPTIONS.find((r) => r.minutes !== null && r.minutes === before);
    if (match) return match.key;
  }
  return "custom";
}

export type TaskBucket = "overdue" | "today" | "upcoming" | "someday" | "done";
export const TASK_BUCKET_LABELS: Record<TaskBucket, string> = { overdue: "Overdue", today: "Today", upcoming: "Coming up", someday: "No due date", done: "Done" };

/** Where a task sits on the list. */
export function taskBucket(t: { dueAt: Date | null; doneAt: Date | null }, now: Date): TaskBucket {
  if (t.doneAt) return "done";
  if (!t.dueAt) return "someday";
  if (t.dueAt.getTime() < now.getTime()) return "overdue";
  return ukDate(t.dueAt) === ukDate(now) ? "today" : "upcoming";
}

/** A date-time typed in UK time ("2026-11-20T09:30", as from <input type="datetime-local">), or null if blank or not one. */
export function ukLocalToDate(v: string | null | undefined): Date | null {
  const m = v?.trim().match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}:00${londonOffset(m[1]!)}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** The value for a datetime-local input showing this moment in UK time. */
export function dateToUkLocal(d: Date | null | undefined): string {
  if (!d) return "";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
