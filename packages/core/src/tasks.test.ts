import { describe, expect, it } from "vitest";
import { dateToUkLocal, reminderAt, reminderKeyFor, taskBucket, ukLocalToDate } from "./tasks";

const due = new Date("2026-11-20T10:00:00Z");

describe("reminderAt", () => {
  it("counts back from the due time", () => {
    expect(reminderAt({ dueAt: due, reminder: "1h" })).toEqual({ ok: true, at: new Date("2026-11-20T09:00:00Z") });
    expect(reminderAt({ dueAt: due, reminder: "1d" })).toEqual({ ok: true, at: new Date("2026-11-19T10:00:00Z") });
    expect(reminderAt({ dueAt: due, reminder: "at_due" })).toEqual({ ok: true, at: due });
  });
  it("needs a due time or a chosen time", () => {
    expect(reminderAt({ dueAt: null, reminder: "1h" }).ok).toBe(false);
    expect(reminderAt({ dueAt: null, reminder: "custom" }).ok).toBe(false);
    expect(reminderAt({ dueAt: null, reminder: "custom", customAt: due })).toEqual({ ok: true, at: due });
    expect(reminderAt({ dueAt: due, reminder: "none" })).toEqual({ ok: true, at: null });
  });
  it("reads back the option for editing", () => {
    expect(reminderKeyFor(due, new Date("2026-11-20T09:45:00Z"))).toBe("15m");
    expect(reminderKeyFor(due, null)).toBe("none");
    expect(reminderKeyFor(due, new Date("2026-11-20T08:12:00Z"))).toBe("custom");
    expect(reminderKeyFor(null, due)).toBe("custom");
  });
});

describe("taskBucket", () => {
  const now = new Date("2026-11-20T09:00:00Z");
  it("sorts by UK day", () => {
    expect(taskBucket({ dueAt: new Date("2026-11-20T08:00:00Z"), doneAt: null }, now)).toBe("overdue");
    expect(taskBucket({ dueAt: new Date("2026-11-20T17:00:00Z"), doneAt: null }, now)).toBe("today");
    expect(taskBucket({ dueAt: new Date("2026-11-21T09:00:00Z"), doneAt: null }, now)).toBe("upcoming");
    expect(taskBucket({ dueAt: null, doneAt: null }, now)).toBe("someday");
    expect(taskBucket({ dueAt: null, doneAt: now }, now)).toBe("done");
  });
});

describe("UK local times", () => {
  it("reads and writes datetime-local values in UK time, summer and winter", () => {
    expect(ukLocalToDate("2026-07-01T09:30")!.toISOString()).toBe("2026-07-01T08:30:00.000Z");
    expect(ukLocalToDate("2026-12-01T09:30")!.toISOString()).toBe("2026-12-01T09:30:00.000Z");
    expect(ukLocalToDate("")).toBeNull();
    expect(ukLocalToDate("tomorrow")).toBeNull();
    expect(dateToUkLocal(new Date("2026-07-01T08:30:00Z"))).toBe("2026-07-01T09:30");
    expect(dateToUkLocal(null)).toBe("");
  });
});
