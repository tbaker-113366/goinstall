import { z } from "zod";
import { asUser } from "@/lib/auth";
import { AERIAL_SIZE_PX, AERIAL_ZOOM, googleMaps } from "@/lib/site";

const query = z.object({
  /** 21 asks for one of four sharper quarter tiles (dx, dy = -1 or 1) around the site. */
  z: z.coerce
    .number()
    .int()
    .min(AERIAL_ZOOM)
    .max(AERIAL_ZOOM + 1)
    .default(AERIAL_ZOOM),
  dx: z.coerce.number().int().min(-1).max(1).default(0),
  dy: z.coerce.number().int().min(-1).max(1).default(0),
});

/** Move a position by whole Web Mercator pixels at this zoom, so neighbouring tiles meet exactly. */
function shiftPixels(
  at: { lat: number; lng: number },
  zoom: number,
  px: number,
  py: number,
) {
  const world = 256 * 2 ** zoom;
  const s = Math.sin((at.lat * Math.PI) / 180);
  const x = ((at.lng + 180) / 360) * world + px;
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world + py;
  const lng = (x / world) * 360 - 180;
  const lat =
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / world))) * 180) / Math.PI;
  return { lat, lng };
}

/**
 * Satellite image of a project's site, fetched server-side so the Google key
 * never reaches the browser. Only staff who can see the project get it.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  if (!z.uuid().safeParse(projectId).success)
    return new Response("Not found", { status: 404 });
  const q = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return new Response("Bad request", { status: 400 });
  const maps = googleMaps();
  if (!maps) return new Response("Maps not configured", { status: 404 });
  const project = await asUser((tx) =>
    tx
      .selectFrom("projects")
      .select(["lat", "lng"])
      .where("id", "=", projectId)
      .executeTakeFirst(),
  );
  if (!project || project.lat == null || project.lng == null)
    return new Response("No site position", { status: 404 });
  const { z: zoom, dx, dy } = q.data;
  const half = AERIAL_SIZE_PX / 2;
  const centre =
    zoom > AERIAL_ZOOM
      ? shiftPixels(
          { lat: project.lat, lng: project.lng },
          zoom,
          dx * half,
          dy * half,
        )
      : { lat: project.lat, lng: project.lng };
  const res = await fetch(
    maps.staticMapUrl(centre, { zoom, size: AERIAL_SIZE_PX }),
  );
  if (!res.ok) return new Response("Aerial image unavailable", { status: 502 });
  return new Response(res.body, {
    headers: {
      "Content-Type": res.headers.get("Content-Type") ?? "image/png",
      "Cache-Control": "private, max-age=86400",
    },
  });
}
