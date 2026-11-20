import { dateToUkLocal, reminderKeyFor, taskBucket } from "@goinstall/core";
import type { Tx } from "@goinstall/db";
import { formatDateTime } from "./utils";
import type { TaskRow } from "@/components/tasks";

/** Tasks with who they're for and what they're about, soonest first (no due date last). */
export async function listTasks(tx: Tx, f: { assignedTo?: string; contactId?: string; projectId?: string; done?: boolean; limit?: number } = {}): Promise<TaskRow[]> {
  let q = tx
    .selectFrom("tasks as t")
    .innerJoin("users as u", (j) => j.onRef("u.id", "=", "t.assigned_to").onRef("u.company_id", "=", "t.company_id"))
    .leftJoin("projects as p", (j) => j.onRef("p.id", "=", "t.project_id").onRef("p.company_id", "=", "t.company_id"))
    .leftJoin("contacts as c", (j) => j.on((eb) => eb.and([eb("c.company_id", "=", eb.ref("t.company_id")), eb.or([eb("c.id", "=", eb.ref("t.contact_id")), eb("c.id", "=", eb.ref("p.contact_id"))])])))
    .select(["t.id", "t.title", "t.notes", "t.due_at", "t.remind_at", "t.reminded_at", "t.done_at", "t.assigned_to", "u.full_name as assignee", "t.contact_id", "t.project_id", "c.id as about_contact_id", "c.name as contact_name", "p.site_address_line1 as site"])
    .orderBy((eb) => eb.case().when("t.due_at", "is", null).then(1).else(0).end())
    .orderBy("t.due_at")
    .orderBy("t.created_at")
    .limit(f.limit ?? 300);
  if (f.assignedTo) q = q.where("t.assigned_to", "=", f.assignedTo);
  if (f.projectId) q = q.where("t.project_id", "=", f.projectId);
  if (f.contactId) q = q.where((eb) => eb.or([eb("t.contact_id", "=", f.contactId!), eb("p.contact_id", "=", f.contactId!)]));
  if (f.done !== undefined) q = q.where("t.done_at", f.done ? "is not" : "is", null);
  const now = new Date();
  // Dates are worded here, on the server, so the page and the browser agree.
  return (await q.execute()).map((t) => ({
    id: t.id,
    title: t.title,
    notes: t.notes,
    assignedTo: t.assigned_to,
    assignee: t.assignee,
    contactId: t.about_contact_id,
    contactName: t.contact_name,
    projectId: t.project_id,
    site: t.site,
    done: Boolean(t.done_at),
    bucket: taskBucket({ dueAt: t.due_at, doneAt: t.done_at }, now),
    dueText: t.due_at ? formatDateTime(t.due_at) : null,
    remindText: t.remind_at && !t.done_at ? (t.reminded_at ? "Reminder sent" : `Reminder ${formatDateTime(t.remind_at)}`) : null,
    dueLocal: dateToUkLocal(t.due_at),
    remindLocal: dateToUkLocal(t.remind_at),
    reminder: reminderKeyFor(t.due_at, t.remind_at),
  }));
}

/** People a task can be given to. */
export const taskStaff = (tx: Tx) => tx.selectFrom("users").select(["id", "full_name"]).where("is_active", "=", true).where("role", "in", ["admin", "office"]).orderBy("full_name").execute();
