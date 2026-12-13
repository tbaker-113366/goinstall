import { timingSafeEqual } from "node:crypto";
import { runReminders } from "@/lib/reminders";
import { purgeOldSunlight } from "@/lib/sunlight";
import { runTaskReminders } from "@/lib/tasks";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Vercel cron (daily, see vercel.json): calls with "Authorization: Bearer <CRON_SECRET>". */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET isn't set" }, { status: 503 });
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return Response.json({ error: "Unauthorised" }, { status: 401 });
  // Task reminders are normally sent every 5 minutes by the database; this is the daily fallback.
  return Response.json({ ...(await runReminders()), tasks: await runTaskReminders(), sunlightMapsDeleted: await purgeOldSunlight() });
}
