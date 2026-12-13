import "server-only";
import { buildFluxGrid, encodeFluxValues, utmZoneOfEpsg } from "@goinstall/core";
import { sql, withService, type Tx } from "@goinstall/db";
import { db } from "@/lib/db";
import { googleMaps } from "@/lib/site";

/** Google lets these files be stored for 30 days at most. */
export const SUNLIGHT_MAX_AGE_DAYS = 30;
const PROVIDER = "google_solar_flux";
/** Largest area the map covers either side of the site centre, metres. */
const MAX_HALF_M = 40;

/** The sunlight grid as sent to the designer: values are base64 16-bit (encodeFluxValues). */
export interface StoredSunlight {
  x0: number;
  y0: number;
  cell: number;
  cols: number;
  rows: number;
  best: number;
  values: string;
  imageryDate: string | null;
  quality: string | null;
  fetchedAt: string;
}

export interface PlanBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Clip the requested area to the map's reach around the site centre. */
export function clipBounds(b: PlanBounds): PlanBounds {
  const c = (v: number) => Math.max(-MAX_HALF_M, Math.min(MAX_HALF_M, v));
  const out = { minX: c(b.minX), minY: c(b.minY), maxX: c(b.maxX), maxY: c(b.maxY) };
  if (out.maxX - out.minX < 2 || out.maxY - out.minY < 2) return { minX: -15, minY: -15, maxX: 15, maxY: 15 };
  return out;
}

/** The project's stored sunlight map, if it's for this position and under 30 days old. */
export async function storedSunlight(tx: Tx, projectId: string, at: { lat: number; lng: number } | null): Promise<StoredSunlight | null> {
  if (!at) return null;
  const row = await tx
    .selectFrom("roof_data_cache")
    .select(["lat", "lng", "status", "response", "fetched_at"])
    .where("project_id", "=", projectId)
    .where("provider", "=", PROVIDER)
    .executeTakeFirst();
  if (!row || row.status !== "ok") return null;
  if (Date.now() - row.fetched_at.getTime() > SUNLIGHT_MAX_AGE_DAYS * 86_400_000) return null;
  if (Math.abs(Number(row.lat) - at.lat) > 1e-6 || Math.abs(Number(row.lng) - at.lng) > 1e-6) return null;
  return { ...(row.response as unknown as Omit<StoredSunlight, "fetchedAt">), fetchedAt: row.fetched_at.toISOString() };
}

/** Fetch Google's sunlight map for the area (one billed call), turn it into the plan grid and store it. */
export async function fetchSunlight(
  tx: Tx,
  projectId: string,
  at: { lat: number; lng: number },
  requested: PlanBounds,
): Promise<{ status: "ok"; sunlight: StoredSunlight } | { status: "no_coverage" | "not_configured" } | { status: "error"; error: string }> {
  const maps = googleMaps();
  if (!maps) return { status: "not_configured" };
  const bounds = clipBounds(requested);
  const radius = Math.ceil(Math.max(...[bounds.minX, bounds.maxX].flatMap((x) => [bounds.minY, bounds.maxY].map((y) => Math.hypot(x, y))))) + 2;
  let layers;
  try {
    layers = await maps.sunlightLayers(at, radius);
  } catch (e) {
    return { status: "error", error: e instanceof Error ? e.message.slice(0, 300) : String(e) };
  }
  if (layers.status !== "ok") return { status: "no_coverage" };
  const utm = layers.flux.epsg ? utmZoneOfEpsg(layers.flux.epsg) : null;
  if (!utm) return { status: "error", error: `Unexpected map projection (EPSG ${layers.flux.epsg ?? "unknown"})` };
  const grid = buildFluxGrid(layers.flux, layers.mask, utm, at, bounds, 0.25);
  if (!grid.best) return { status: "no_coverage" };
  const stored: Omit<StoredSunlight, "fetchedAt"> = {
    x0: grid.x0,
    y0: grid.y0,
    cell: grid.cell,
    cols: grid.cols,
    rows: grid.rows,
    best: grid.best,
    values: encodeFluxValues(grid.values),
    imageryDate: layers.imageryDate,
    quality: layers.imageryQuality,
  };
  const response = JSON.stringify(stored);
  const row = await tx
    .insertInto("roof_data_cache")
    .values({ project_id: projectId, provider: PROVIDER, lat: at.lat, lng: at.lng, status: "ok", imagery_quality: layers.imageryQuality, response })
    .onConflict((oc) =>
      oc.columns(["company_id", "project_id", "provider"]).doUpdateSet({ lat: at.lat, lng: at.lng, status: "ok", imagery_quality: layers.imageryQuality, response, fetched_at: sql<Date>`now()` }),
    )
    .returning("fetched_at")
    .executeTakeFirstOrThrow();
  return { status: "ok", sunlight: { ...stored, fetchedAt: row.fetched_at.toISOString() } };
}

/** Delete sunlight maps older than Google's 30-day storage limit (daily cron). */
export async function purgeOldSunlight(): Promise<number> {
  return withService(db(), async (tx) => {
    const rows = await tx
      .deleteFrom("roof_data_cache")
      .where("provider", "=", PROVIDER)
      .where("fetched_at", "<", sql<Date>`now() - make_interval(days => ${SUNLIGHT_MAX_AGE_DAYS})`)
      .returning("id")
      .execute();
    return rows.length;
  });
}
