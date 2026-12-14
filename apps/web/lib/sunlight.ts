import "server-only";
import {
  buildFluxGrid,
  buildPhotoGrid,
  encodeFluxValues,
  utmZoneOfEpsg,
} from "@goinstall/core";
import jpeg from "jpeg-js";
import { sql, withService, type Tx } from "@goinstall/db";
import { db } from "@/lib/db";
import { googleMaps } from "@/lib/site";

/** Google lets these files be stored for 30 days at most. */
export const SUNLIGHT_MAX_AGE_DAYS = 30;
const PROVIDER = "google_solar_flux";
/** Google's aerial photo of the site (Solar API rgb layer), stored with the sunlight map. */
const PHOTO_PROVIDER = "google_solar_photo";
/** The photo covers this far either side of the site centre, metres. */
const PHOTO_HALF_M = 35;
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
  const out = {
    minX: c(b.minX),
    minY: c(b.minY),
    maxX: c(b.maxX),
    maxY: c(b.maxY),
  };
  if (out.maxX - out.minX < 2 || out.maxY - out.minY < 2)
    return { minX: -15, minY: -15, maxX: 15, maxY: 15 };
  return out;
}

/** The project's stored sunlight map, if it's for this position and under 30 days old. */
export async function storedSunlight(
  tx: Tx,
  projectId: string,
  at: { lat: number; lng: number } | null,
): Promise<StoredSunlight | null> {
  if (!at) return null;
  const row = await tx
    .selectFrom("roof_data_cache")
    .select(["lat", "lng", "status", "response", "fetched_at"])
    .where("project_id", "=", projectId)
    .where("provider", "=", PROVIDER)
    .executeTakeFirst();
  if (
    !row ||
    row.status !== "ok" ||
    !fresh(row.fetched_at) ||
    !samePlace(row, at)
  )
    return null;
  return {
    ...(row.response as unknown as Omit<StoredSunlight, "fetchedAt">),
    fetchedAt: row.fetched_at.toISOString(),
  };
}

/** Where Google's aerial photo sits on the plan (the picture itself is served by the photo route). */
export interface SitePhoto {
  x0: number;
  y0: number;
  width: number;
  height: number;
  imageryDate: string | null;
  quality: string | null;
  fetchedAt: string;
}

const fresh = (fetchedAt: Date) =>
  Date.now() - fetchedAt.getTime() <= SUNLIGHT_MAX_AGE_DAYS * 86_400_000;
const samePlace = (
  row: { lat: unknown; lng: unknown },
  at: { lat: number; lng: number },
) =>
  Math.abs(Number(row.lat) - at.lat) <= 1e-6 &&
  Math.abs(Number(row.lng) - at.lng) <= 1e-6;

/** The project's stored aerial photo, if it's for this position and under 30 days old. */
export async function storedSitePhoto(
  tx: Tx,
  projectId: string,
  at: { lat: number; lng: number } | null,
): Promise<SitePhoto | null> {
  if (!at) return null;
  const row = await tx
    .selectFrom("roof_data_cache")
    .select([
      "lat",
      "lng",
      "status",
      "fetched_at",
      sql<Omit<SitePhoto, "fetchedAt">>`response - 'jpeg'`.as("meta"),
    ])
    .where("project_id", "=", projectId)
    .where("provider", "=", PHOTO_PROVIDER)
    .executeTakeFirst();
  if (
    !row ||
    row.status !== "ok" ||
    !fresh(row.fetched_at) ||
    !samePlace(row, at)
  )
    return null;
  return { ...row.meta, fetchedAt: row.fetched_at.toISOString() };
}

/** The stored photo as JPEG bytes (for the photo route). */
export async function sitePhotoJpeg(
  tx: Tx,
  projectId: string,
): Promise<Buffer | null> {
  const row = await tx
    .selectFrom("roof_data_cache")
    .select(["fetched_at", sql<string | null>`response ->> 'jpeg'`.as("jpeg")])
    .where("project_id", "=", projectId)
    .where("provider", "=", PHOTO_PROVIDER)
    .where("status", "=", "ok")
    .executeTakeFirst();
  if (!row?.jpeg || !fresh(row.fetched_at)) return null;
  return Buffer.from(row.jpeg, "base64");
}

async function store(
  tx: Tx,
  projectId: string,
  provider: string,
  at: { lat: number; lng: number },
  quality: string | null,
  response: string,
) {
  return tx
    .insertInto("roof_data_cache")
    .values({
      project_id: projectId,
      provider,
      lat: at.lat,
      lng: at.lng,
      status: "ok",
      imagery_quality: quality,
      response,
    })
    .onConflict((oc) =>
      oc
        .columns(["company_id", "project_id", "provider"])
        .doUpdateSet({
          lat: at.lat,
          lng: at.lng,
          status: "ok",
          imagery_quality: quality,
          response,
          fetched_at: sql<Date>`now()`,
        }),
    )
    .returning("fetched_at")
    .executeTakeFirstOrThrow();
}

/**
 * Fetch Google's site layers (one billed call): the sunlight map, turned into
 * the plan grid, and the aerial photo, resampled onto the plan. Both are stored.
 */
export async function fetchSunlight(
  tx: Tx,
  projectId: string,
  at: { lat: number; lng: number },
  requested: PlanBounds | null,
): Promise<
  | { status: "ok"; sunlight: StoredSunlight; photo: SitePhoto | null }
  | { status: "no_coverage" | "not_configured" }
  | { status: "error"; error: string }
> {
  const maps = googleMaps();
  if (!maps) return { status: "not_configured" };
  const photoBounds = {
    minX: -PHOTO_HALF_M,
    minY: -PHOTO_HALF_M,
    maxX: PHOTO_HALF_M,
    maxY: PHOTO_HALF_M,
  };
  const bounds = requested ? clipBounds(requested) : photoBounds;
  const reach = (b: PlanBounds) =>
    Math.max(
      ...[b.minX, b.maxX].flatMap((x) =>
        [b.minY, b.maxY].map((y) => Math.hypot(x, y)),
      ),
    );
  const radius = Math.ceil(Math.max(reach(bounds), reach(photoBounds))) + 2;
  let layers;
  try {
    layers = await maps.sunlightLayers(at, radius);
  } catch (e) {
    return {
      status: "error",
      error: e instanceof Error ? e.message.slice(0, 300) : String(e),
    };
  }
  if (layers.status !== "ok") return { status: "no_coverage" };
  const utm = layers.flux.epsg ? utmZoneOfEpsg(layers.flux.epsg) : null;
  if (!utm)
    return {
      status: "error",
      error: `Unexpected map projection (EPSG ${layers.flux.epsg ?? "unknown"})`,
    };
  const grid = buildFluxGrid(layers.flux, layers.mask, utm, at, bounds, 0.25);
  if (!grid.best) return { status: "no_coverage" };
  let photo: SitePhoto | null = null;
  const pic = layers.rgb
    ? buildPhotoGrid(layers.rgb, utm, at, photoBounds, 0.1)
    : null;
  if (pic) {
    const encoded = jpeg.encode(
      { data: Buffer.from(pic.rgba.buffer), width: pic.cols, height: pic.rows },
      88,
    );
    const meta = {
      x0: pic.x0,
      y0: pic.y0,
      width: pic.cols * pic.cell,
      height: pic.rows * pic.cell,
      imageryDate: layers.imageryDate,
      quality: layers.imageryQuality,
    };
    const saved = await store(
      tx,
      projectId,
      PHOTO_PROVIDER,
      at,
      layers.imageryQuality,
      JSON.stringify({ ...meta, jpeg: encoded.data.toString("base64") }),
    );
    photo = { ...meta, fetchedAt: saved.fetched_at.toISOString() };
  }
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
  const row = await store(
    tx,
    projectId,
    PROVIDER,
    at,
    layers.imageryQuality,
    JSON.stringify(stored),
  );
  return {
    status: "ok",
    sunlight: { ...stored, fetchedAt: row.fetched_at.toISOString() },
    photo,
  };
}

/** Delete sunlight maps older than Google's 30-day storage limit (daily cron). */
export async function purgeOldSunlight(): Promise<number> {
  return withService(db(), async (tx) => {
    const rows = await tx
      .deleteFrom("roof_data_cache")
      .where("provider", "in", [PROVIDER, PHOTO_PROVIDER])
      .where(
        "fetched_at",
        "<",
        sql<Date>`now() - make_interval(days => ${SUNLIGHT_MAX_AGE_DAYS})`,
      )
      .returning("id")
      .execute();
    return rows.length;
  });
}
