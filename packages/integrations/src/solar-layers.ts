/**
 * Google Solar API data layers: the annual sunlight (flux) map and the roof
 * mask as GeoTIFFs. Billed per call; GoInstall stores the result per project
 * for at most 30 days (Google's storage limit for these files).
 */
import { fromArrayBuffer } from "geotiff";

/** One GeoTIFF band on a north-up grid in projected metres. */
export interface GeoRaster {
  width: number;
  height: number;
  /** Projected coordinates of the top-left corner. */
  left: number;
  top: number;
  pixelWidth: number;
  pixelHeight: number;
  values: ArrayLike<number>;
  /** EPSG code of the projection (a UTM zone, e.g. 32630). */
  epsg: number | null;
}

/** The aerial photo: red, green and blue bands on the same kind of grid, values 0-255 interleaved. */
export type GeoRgb = GeoRaster;

export type SunlightLayers =
  | { status: "ok"; flux: GeoRaster; mask: GeoRaster; rgb: GeoRgb | null; imageryDate: string | null; imageryQuality: string | null }
  | { status: "no_coverage" };

/** Decode the first band of a GeoTIFF (or the first three, interleaved, for the photo). */
export async function readGeoTiff(buffer: ArrayBuffer, bands: 1 | 3 = 1): Promise<GeoRaster> {
  const tiff = await fromArrayBuffer(buffer);
  const image = await tiff.getImage();
  const [left, top] = image.getOrigin() as [number, number];
  const [rx, ry] = image.getResolution() as [number, number];
  const rasters = (await image.readRasters({ samples: bands === 3 ? [0, 1, 2] : [0], interleave: true })) as unknown as ArrayLike<number>;
  const keys = (image.getGeoKeys() ?? {}) as Record<string, number | undefined>;
  return {
    width: image.getWidth(),
    height: image.getHeight(),
    left,
    top,
    pixelWidth: Math.abs(rx),
    pixelHeight: Math.abs(ry),
    values: rasters,
    epsg: keys.ProjectedCSTypeGeoKey ?? null,
  };
}

type DataLayersResponse = {
  annualFluxUrl?: string;
  maskUrl?: string;
  rgbUrl?: string;
  imageryQuality?: string;
  imageryDate?: { year: number; month: number; day: number };
  error?: { status?: string; message: string };
};

export async function fetchSunlightLayers(
  { apiKey, fetch: fetchImpl = fetch }: { apiKey: string; fetch?: typeof fetch },
  at: { lat: number; lng: number },
  radiusM: number,
): Promise<SunlightLayers> {
  const params = new URLSearchParams({
    "location.latitude": at.lat.toFixed(6),
    "location.longitude": at.lng.toFixed(6),
    radiusMeters: String(Math.round(radiusM)),
    view: "IMAGERY_AND_ANNUAL_FLUX_LAYERS",
    requiredQuality: "MEDIUM",
    // The photo's finest size (where Google has 10 cm aerial imagery); the
    // sunlight map is resampled to 25 cm cells afterwards.
    pixelSizeMeters: "0.1",
    key: apiKey,
  });
  const res = await fetchImpl(`https://solar.googleapis.com/v1/dataLayers:get?${params}`);
  const body = (await res.json()) as DataLayersResponse;
  if (res.status === 404 || body.error?.status === "NOT_FOUND") return { status: "no_coverage" };
  if (!res.ok) throw new Error(`Solar API: ${body.error?.message ?? res.status}`);
  if (!body.annualFluxUrl || !body.maskUrl) return { status: "no_coverage" };
  const download = async (url: string, bands: 1 | 3 = 1) => {
    const r = await fetchImpl(`${url}${url.includes("?") ? "&" : "?"}key=${encodeURIComponent(apiKey)}`);
    if (!r.ok) throw new Error(`Solar API: could not download the sunlight map (${r.status})`);
    return readGeoTiff(await r.arrayBuffer(), bands);
  };
  const [flux, mask, rgb] = await Promise.all([
    download(body.annualFluxUrl),
    download(body.maskUrl),
    // The photo is a bonus: without it the sunlight map still works.
    body.rgbUrl ? download(body.rgbUrl, 3).catch(() => null) : Promise.resolve(null),
  ]);
  const d = body.imageryDate;
  return {
    status: "ok",
    flux,
    mask,
    rgb,
    imageryQuality: body.imageryQuality ?? null,
    imageryDate: d ? `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}` : null,
  };
}
