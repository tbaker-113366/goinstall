/**
 * Sunlight on the roof, panel by panel, from Google's annual flux map: a grid
 * of yearly sunlight in kWh per kW of panels per year, which already takes in
 * shade from trees, chimneys and neighbouring buildings. The raster (UTM) is
 * resampled once into the designer's own plan grid (metres east/south of the
 * site position) so panels can be measured as they're moved.
 *
 * These are a guide for placing panels. Quote figures stay on the MCS method.
 */

export interface LatLng {
  lat: number;
  lng: number;
}

const R = 6378137;

/** Plan metres (x east, y south of the site position) to latitude/longitude; the inverse of the designer's projection. */
export function planToLatLng(origin: LatLng, p: { x: number; y: number }): LatLng {
  return {
    lat: origin.lat - (p.y * 180) / (Math.PI * R),
    lng: origin.lng + (p.x * 180) / (Math.PI * R * Math.cos((origin.lat * Math.PI) / 180)),
  };
}

/** WGS84 latitude/longitude to UTM easting/northing in a given zone (northern hemisphere unless `south`). */
export function latLngToUtm(lat: number, lng: number, zone: number, south = false): { e: number; n: number } {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180;
  const lambda0 = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180;
  const lambda = (lng * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2;
  const C = ep2 * Math.cos(phi) ** 2;
  const A = Math.cos(phi) * (lambda - lambda0);
  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  const e = k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000;
  let n = k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720));
  if (south) n += 10_000_000;
  return { e, n };
}

/** The UTM zone in an EPSG code (326zz north, 327zz south), or null for anything else. */
export function utmZoneOfEpsg(epsg: number): { zone: number; south: boolean } | null {
  if (epsg > 32600 && epsg <= 32660) return { zone: epsg - 32600, south: false };
  if (epsg > 32700 && epsg <= 32760) return { zone: epsg - 32700, south: true };
  return null;
}

/** A GeoTIFF band on a north-up grid: top-left corner in projected metres, pixel size, values row by row. */
export interface Raster {
  width: number;
  height: number;
  /** Projected coordinates of the top-left corner of the top-left pixel. */
  left: number;
  top: number;
  pixelWidth: number;
  pixelHeight: number;
  values: ArrayLike<number>;
}

function sample(r: Raster, e: number, n: number): number | null {
  const col = Math.floor((e - r.left) / r.pixelWidth);
  const row = Math.floor((r.top - n) / r.pixelHeight);
  if (col < 0 || row < 0 || col >= r.width || row >= r.height) return null;
  const v = r.values[row * r.width + col]!;
  return Number.isFinite(v) ? v : null;
}

/** Sunlight on the plan: a grid of kWh/kW/year (0 = not roof or no data), with the best roof value. */
export interface FluxGrid {
  /** Plan position of the grid's top-left corner, metres. */
  x0: number;
  y0: number;
  cell: number;
  cols: number;
  rows: number;
  values: number[];
  /** The sunniest roof spot (98th percentile, so one odd pixel doesn't set it). */
  best: number;
}

/**
 * Resample the flux raster (and the roof mask) onto the plan grid. Cells off
 * the roof, or where Google has no figure (-9999), are 0.
 */
export function buildFluxGrid(
  flux: Raster,
  mask: Raster | null,
  utm: { zone: number; south: boolean },
  origin: LatLng,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  cell = 0.25,
): FluxGrid {
  const cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / cell));
  const rows = Math.max(1, Math.ceil((bounds.maxY - bounds.minY) / cell));
  const values: number[] = new Array(cols * rows).fill(0);
  const onRoof: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ll = planToLatLng(origin, { x: bounds.minX + (c + 0.5) * cell, y: bounds.minY + (r + 0.5) * cell });
      const { e, n } = latLngToUtm(ll.lat, ll.lng, utm.zone, utm.south);
      if (mask && !sample(mask, e, n)) continue;
      const v = sample(flux, e, n);
      if (v === null || v <= 0) continue;
      const k = Math.round(v);
      values[r * cols + c] = k;
      onRoof.push(k);
    }
  }
  onRoof.sort((a, b) => a - b);
  const best = onRoof.length ? onRoof[Math.min(onRoof.length - 1, Math.floor(onRoof.length * 0.98))]! : 0;
  return { x0: bounds.minX, y0: bounds.minY, cell, cols, rows, values, best };
}

/** The flux at a plan point, or null off the roof. */
export function fluxAt(g: FluxGrid, p: { x: number; y: number }): number | null {
  const c = Math.floor((p.x - g.x0) / g.cell);
  const r = Math.floor((p.y - g.y0) / g.cell);
  if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return null;
  const v = g.values[r * g.cols + c]!;
  return v > 0 ? v : null;
}

/** A roof face as the designer draws it: centre, size along the ridge and up the slope, pitch and facing. */
export interface PlanFace {
  origin: { x: number; y: number };
  width: number;
  depth: number;
  pitch: number;
  azimuth: number;
}

/** A point on a roof face (metres along the ridge, metres up the slope) to plan metres. Matches the designer's drawing. */
export function faceToPlan(f: PlanFace, p: { x: number; y: number }): { x: number; y: number } {
  const cos = Math.cos((f.pitch * Math.PI) / 180);
  const x = p.x - f.width / 2;
  const y = p.y * cos - (f.depth * cos) / 2;
  const t = ((f.azimuth - 180) * Math.PI) / 180;
  return { x: f.origin.x + x * Math.cos(t) - y * Math.sin(t), y: f.origin.y + x * Math.sin(t) + y * Math.cos(t) };
}

/**
 * A panel's average sunlight (kWh/kW/year), sampled across it; null when too
 * little of it is over roof Google has a figure for.
 */
export function panelFlux(g: FluxGrid, f: PlanFace, panel: { x: number; y: number; w: number; h: number }, steps = 5): number | null {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const v = fluxAt(g, faceToPlan(f, { x: panel.x + ((i + 0.5) / steps) * panel.w, y: panel.y + ((j + 0.5) / steps) * panel.h }));
      if (v !== null) {
        sum += v;
        n++;
      }
    }
  }
  return n >= (steps * steps) / 2 ? sum / n : null;
}

/** About how much a panel makes in a year from its sunlight: flux × its size in kW (before inverter and other losses). */
export const panelYearlyKwh = (flux: number, panelWatts: number) => Math.round((flux * panelWatts) / 1000);

/** Heat colour for a share of the best spot: deep orange at the best, pale yellow lower down, grey-blue in shade. */
export function sunColour(share: number): string {
  const s = Math.max(0, Math.min(1, share));
  if (s >= 0.6) {
    // 60% → pale yellow (255,236,153), 100% → orange (240,120,20).
    const t = (s - 0.6) / 0.4;
    return `rgb(${Math.round(255 - 15 * t)},${Math.round(236 - 116 * t)},${Math.round(153 - 133 * t)})`;
  }
  // 0% → slate (120,130,160), 60% → pale yellow.
  const t = s / 0.6;
  return `rgb(${Math.round(120 + 135 * t)},${Math.round(130 + 106 * t)},${Math.round(160 - 7 * t)})`;
}

/** Compact storage: the grid's values as base64 of little-endian 16-bit numbers. */
export function encodeFluxValues(values: number[]): string {
  const bytes = new Uint8Array(values.length * 2);
  values.forEach((v, i) => {
    const k = Math.max(0, Math.min(65535, Math.round(v)));
    bytes[i * 2] = k & 255;
    bytes[i * 2 + 1] = k >> 8;
  });
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function decodeFluxValues(b64: string): number[] {
  const bin = atob(b64);
  const out: number[] = new Array(bin.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
  return out;
}

/** The aerial photo on the plan, north up, as RGBA bytes ready to encode as an image. */
export interface PhotoGrid {
  x0: number;
  y0: number;
  cell: number;
  cols: number;
  rows: number;
  rgba: Uint8ClampedArray;
}

/**
 * Resample Google's aerial photo (red, green, blue interleaved on a UTM grid)
 * onto the plan, bilinear so it stays smooth when zoomed. Over a site this
 * size plan → UTM is affine, so it's worked out once from three points.
 * Returns null when the photo doesn't cover the area.
 */
export function buildPhotoGrid(
  rgb: Raster,
  utm: { zone: number; south: boolean },
  origin: LatLng,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  cell = 0.1,
): PhotoGrid | null {
  const cols = Math.max(1, Math.round((bounds.maxX - bounds.minX) / cell));
  const rows = Math.max(1, Math.round((bounds.maxY - bounds.minY) / cell));
  const toUtm = (x: number, y: number) => {
    const ll = planToLatLng(origin, { x, y });
    return latLngToUtm(ll.lat, ll.lng, utm.zone, utm.south);
  };
  const o = toUtm(bounds.minX, bounds.minY);
  const ex = toUtm(bounds.maxX, bounds.minY);
  const ey = toUtm(bounds.minX, bounds.maxY);
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxY - bounds.minY;
  // UTM change per plan metre along x and y.
  const dEx = (ex.e - o.e) / w;
  const dNx = (ex.n - o.n) / w;
  const dEy = (ey.e - o.e) / h;
  const dNy = (ey.n - o.n) / h;
  const rgba = new Uint8ClampedArray(cols * rows * 4);
  const W = rgb.width;
  const H = rgb.height;
  let covered = 0;
  for (let r = 0; r < rows; r++) {
    const py = (r + 0.5) * cell;
    for (let c = 0; c < cols; c++) {
      const px = (c + 0.5) * cell;
      const e = o.e + px * dEx + py * dEy;
      const n = o.n + px * dNx + py * dNy;
      // Pixel coordinates measured from pixel centres.
      const fx = (e - rgb.left) / rgb.pixelWidth - 0.5;
      const fy = (rgb.top - n) / rgb.pixelHeight - 0.5;
      const i = (r * cols + c) * 4;
      if (fx < 0 || fy < 0 || fx > W - 1 || fy > H - 1) continue;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = Math.min(W - 1, x0 + 1);
      const y1 = Math.min(H - 1, y0 + 1);
      const tx = fx - x0;
      const ty = fy - y0;
      for (let b = 0; b < 3; b++) {
        const v00 = rgb.values[(y0 * W + x0) * 3 + b]!;
        const v10 = rgb.values[(y0 * W + x1) * 3 + b]!;
        const v01 = rgb.values[(y1 * W + x0) * 3 + b]!;
        const v11 = rgb.values[(y1 * W + x1) * 3 + b]!;
        rgba[i + b] = (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
      }
      rgba[i + 3] = 255;
      covered++;
    }
  }
  if (covered < cols * rows * 0.5) return null;
  return { x0: bounds.minX, y0: bounds.minY, cell, cols, rows, rgba };
}
