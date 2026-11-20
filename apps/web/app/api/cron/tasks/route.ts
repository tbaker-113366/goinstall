import { cronAuthorised, runTaskReminders } from "@/lib/tasks";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Task reminders: called every 5 minutes by the database (pg_cron); the daily reminders cron runs them too. */
export async function GET(request: Request) {
  if (!(await cronAuthorised(request.headers.get("authorization")))) return Response.json({ error: "Unauthorised" }, { status: 401 });
  return Response.json(await runTaskReminders());
}
