"use server";

import { REMINDER_OPTIONS, reminderAt, ukLocalToDate, type ReminderKey } from "@goinstall/core";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { asUser } from "@/lib/auth";
import { notifyTeam } from "@/lib/notify";
import { taskAbout, taskLink } from "@/lib/tasks";
import { formatDateTime } from "@/lib/utils";
import type { ActionResult } from "./crm";

const uuid = z.uuid();
const optionalId = z.union([z.literal(""), z.uuid()]).optional().transform((v) => v || null);

const taskSchema = z.object({
  title: z.string().trim().min(1, "Give the task a name").max(200, "Keep the name under 200 characters"),
  notes: z.string().trim().max(4000).optional().transform((v) => v || null),
  due_at: z.string().optional(),
  reminder: z.enum(REMINDER_OPTIONS.map((r) => r.key) as [ReminderKey, ...ReminderKey[]]).default("none"),
  remind_at: z.string().optional(),
  assigned_to: z.uuid("Choose who it's for"),
  contact_id: optionalId,
  project_id: optionalId,
});

function parse(form: FormData) {
  const p = taskSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the task" } as const;
  const due = p.data.due_at?.trim() ? ukLocalToDate(p.data.due_at) : null;
  if (p.data.due_at?.trim() && !due) return { error: "Choose a due date and time" } as const;
  const r = reminderAt({ dueAt: due, reminder: p.data.reminder, customAt: ukLocalToDate(p.data.remind_at) });
  if (!r.ok) return { error: r.error } as const;
  return { data: { title: p.data.title, notes: p.data.notes, due_at: due, remind_at: r.at, assigned_to: p.data.assigned_to, contact_id: p.data.contact_id, project_id: p.data.project_id } } as const;
}

const refresh = (t: { project_id: string | null; contact_id: string | null }) => {
  revalidatePath("/tasks");
  if (t.project_id) revalidatePath(`/projects/${t.project_id}`);
  if (t.contact_id) revalidatePath(`/contacts/${t.contact_id}`);
  revalidatePath("/", "layout");
};

/** Tell someone they've been given a task (not when you give one to yourself). */
function notifyAssigned(companyId: string, actorName: string, t: { title: string; due_at: Date | null; assigned_to: string; project_id: string | null; contact_id: string | null }) {
  after(async () =>
    notifyTeam(companyId, "task_assigned", {
      projectId: t.project_id,
      recipients: [t.assigned_to],
      link: taskLink(t),
      data: { detail: t.title, installer: actorName, ...(t.due_at ? { when: formatDateTime(t.due_at) } : {}), ...(await taskAbout(companyId, t)) },
    }),
  );
}

/** Add a task (from the Tasks page, a contact or a project). */
export async function createTaskAction(_: ActionResult, form: FormData): Promise<ActionResult> {
  const p = parse(form);
  if ("error" in p) return { error: p.error };
  return asUser(async (tx, session) => {
    const staff = await tx.selectFrom("users").select("id").where("id", "=", p.data.assigned_to).where("is_active", "=", true).where("role", "in", ["admin", "office"]).executeTakeFirst();
    if (!staff) return { error: "Tasks can be given to admins and office staff." };
    await tx.insertInto("tasks").values(p.data).execute();
    if (p.data.assigned_to !== session.userId) notifyAssigned(session.companyId, session.fullName, p.data);
    refresh(p.data);
    return { message: "Task added." };
  });
}

/** Edit a task. A new reminder time means the reminder goes again. */
export async function updateTaskAction(taskId: string, _: ActionResult, form: FormData): Promise<ActionResult> {
  if (!uuid.safeParse(taskId).success) return { error: "Task not found" };
  const p = parse(form);
  if ("error" in p) return { error: p.error };
  return asUser(async (tx, session) => {
    const before = await tx.selectFrom("tasks").select(["assigned_to", "remind_at", "contact_id", "project_id"]).where("id", "=", taskId).executeTakeFirst();
    if (!before) return { error: "Task not found" };
    const staff = await tx.selectFrom("users").select("id").where("id", "=", p.data.assigned_to).where("is_active", "=", true).where("role", "in", ["admin", "office"]).executeTakeFirst();
    if (!staff) return { error: "Tasks can be given to admins and office staff." };
    const reminderMoved = (before.remind_at?.getTime() ?? null) !== (p.data.remind_at?.getTime() ?? null);
    // Where it's linked stays as it was.
    const { contact_id: _c, project_id: _p, ...fields } = p.data;
    await tx
      .updateTable("tasks")
      .set({ ...fields, ...(reminderMoved ? { reminded_at: null } : {}) })
      .where("id", "=", taskId)
      .execute();
    if (p.data.assigned_to !== before.assigned_to && p.data.assigned_to !== session.userId) notifyAssigned(session.companyId, session.fullName, { ...p.data, contact_id: before.contact_id, project_id: before.project_id });
    refresh(before);
    return { message: "Task saved." };
  });
}

/** Tick a task off, or open it again. */
export async function setTaskDoneAction(taskId: string, done: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(taskId).success) return { error: "Task not found" };
  return asUser(async (tx, session) => {
    const t = await tx
      .updateTable("tasks")
      .set(done ? { done_at: new Date(), done_by: session.userId } : { done_at: null, done_by: null })
      .where("id", "=", taskId)
      .returning(["contact_id", "project_id", "title"])
      .executeTakeFirst();
    if (!t) return { error: "Task not found" };
    refresh(t);
    return { message: done ? `Done: ${t.title}` : `Opened again: ${t.title}` };
  });
}

export async function deleteTaskAction(taskId: string): Promise<ActionResult> {
  if (!uuid.safeParse(taskId).success) return { error: "Task not found" };
  return asUser(async (tx) => {
    const t = await tx.deleteFrom("tasks").where("id", "=", taskId).returning(["contact_id", "project_id"]).executeTakeFirst();
    if (!t) return { error: "Task not found" };
    refresh(t);
    return { message: "Task deleted." };
  });
}
