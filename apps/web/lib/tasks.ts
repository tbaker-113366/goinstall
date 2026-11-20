import "server-only";
import { timingSafeEqual } from "node:crypto";
import { sql, withService } from "@goinstall/db";
import { db } from "./db";
import { notifyTeam } from "./notify";
import { formatDateTime } from "./utils";

/** Where a task links to: its project, else its contact, else the task list. */
export const taskLink = (t: { project_id: string | null; contact_id: string | null }) => (t.project_id ? `/projects/${t.project_id}` : t.contact_id ? `/contacts/${t.contact_id}` : "/tasks");

/** Who/where a task is about, for the notification wording. */
export async function taskAbout(companyId: string, t: { project_id: string | null; contact_id: string | null }): Promise<{ customerName?: string; site?: string }> {
  if (!t.project_id && !t.contact_id) return {};
  return withService(db(), async (tx) => {
    if (t.project_id) {
      const p = await tx
        .selectFrom("projects as p")
        .innerJoin("contacts as c", (j) => j.onRef("c.id", "=", "p.contact_id").onRef("c.company_id", "=", "p.company_id"))
        .select(["c.name", "p.site_address_line1", "p.site_town"])
        .where("p.id", "=", t.project_id)
        .where("p.company_id", "=", companyId)
        .executeTakeFirst();
      if (p) return { customerName: p.name, ...(p.site_address_line1 ? { site: [p.site_address_line1, p.site_town].filter(Boolean).join(", ") } : {}) };
    }
    const c = t.contact_id ? await tx.selectFrom("contacts").select("name").where("id", "=", t.contact_id).where("company_id", "=", companyId).executeTakeFirst() : null;
    return c ? { customerName: c.name } : {};
  });
}

/**
 * Send the reminders that are due: each task's reminder goes once (claimed
 * by setting reminded_at first, so overlapping runs can't both send it).
 */
export async function runTaskReminders(now = new Date()): Promise<{ reminded: number }> {
  const due = await withService(db(), (tx) =>
    tx
      .updateTable("tasks")
      .set({ reminded_at: now })
      .where("reminded_at", "is", null)
      .where("done_at", "is", null)
      .where("remind_at", "is not", null)
      .where("remind_at", "<=", now)
      .returning(["id", "company_id", "title", "due_at", "assigned_to", "project_id", "contact_id"])
      .execute(),
  );
  for (const t of due) {
    await notifyTeam(t.company_id, "task_reminder", {
      projectId: t.project_id,
      recipients: [t.assigned_to],
      link: taskLink(t),
      data: { detail: t.title, ...(t.due_at ? { when: formatDateTime(t.due_at) } : {}), ...(await taskAbout(t.company_id, t)) },
    });
  }
  return { reminded: due.length };
}

/** The scheduler's call: Vercel's cron secret, or the token the database's own 5-minute check sends. */
export async function cronAuthorised(header: string | null): Promise<boolean> {
  const given = Buffer.from(header ?? "");
  const ok = (secret: string | null | undefined) => {
    if (!secret) return false;
    const expected = Buffer.from(`Bearer ${secret}`);
    return given.length === expected.length && timingSafeEqual(given, expected);
  };
  if (ok(process.env.CRON_SECRET)) return true;
  const token = await withService(db(), async (tx) => (await sql<{ value: string }>`select value from private.app_settings where key = 'cron_token'`.execute(tx)).rows[0]?.value).catch(() => undefined);
  return ok(token);
}
