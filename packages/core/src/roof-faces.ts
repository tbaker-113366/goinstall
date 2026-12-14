/**
 * Roof faces drawn corner by corner. A face is stored in its own roof-plane
 * frame (x along the ridge, y down the slope from the ridge, metres) with a
 * plan origin, pitch and facing; `outline` holds the drawn corners in that
 * frame. Faces without an outline are the older rectangle (or hipped
 * trapezoid) shape.
 */
import type { Point } from "./solar";

export interface FaceShape {
  width: number;
  depth: number;
  insetLeft?: number;
  insetRight?: number;
  outline?: readonly Point[] | null;
}

export interface FacePlacement extends FaceShape {
  origin: Point;
  pitch: number;
  azimuth: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** The face's corners on the roof plane: the drawn outline, or the rectangle/trapezoid. */
export function facePolygon(s: FaceShape): Point[] {
  if (s.outline && s.outline.length >= 3) return s.outline.map((p) => ({ x: p.x, y: p.y }));
  return [
    { x: s.insetLeft ?? 0, y: 0 },
    { x: s.width - (s.insetRight ?? 0), y: 0 },
    { x: s.width, y: s.depth },
    { x: 0, y: s.depth },
  ];
}

/** A roof-plane point to plan metres (x east, y south of the site centre). Matches the designer's drawing. */
export function roofToPlan(s: FacePlacement, p: Point): Point {
  const cos = Math.cos(rad(s.pitch)) || 1;
  const x = p.x - s.width / 2;
  const y = (p.y - s.depth / 2) * cos;
  const a = rad(s.azimuth - 180);
  return { x: s.origin.x + x * Math.cos(a) - y * Math.sin(a), y: s.origin.y + x * Math.sin(a) + y * Math.cos(a) };
}

/** A plan point to the face's roof plane (the inverse of roofToPlan). */
export function planToRoof(s: FacePlacement, q: Point): Point {
  const cos = Math.cos(rad(s.pitch)) || 1;
  const a = rad(s.azimuth - 180);
  const dx = q.x - s.origin.x;
  const dy = q.y - s.origin.y;
  const x = dx * Math.cos(a) + dy * Math.sin(a);
  const y = -dx * Math.sin(a) + dy * Math.cos(a);
  return { x: x + s.width / 2, y: y / cos + s.depth / 2 };
}

/** Area enclosed by a polygon (shoelace), square metres. */
export function polygonArea(points: readonly Point[]): number {
  let a = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) a += points[j]!.x * points[i]!.y - points[i]!.x * points[j]!.y;
  return Math.abs(a) / 2;
}

/** Sloping area of a face, square metres. */
export function faceArea(s: FaceShape): number {
  return polygonArea(facePolygon(s));
}

/**
 * The facing of a roof drawn from above, taking the first edge drawn as the
 * gutter: the direction straight out from that edge, away from the roof
 * (degrees clockwise from north).
 */
export function gutterAzimuth(plan: readonly Point[]): number {
  if (plan.length < 3) return 180;
  const [a, b] = [plan[0]!, plan[1]!];
  const cx = plan.reduce((s, p) => s + p.x, 0) / plan.length;
  const cy = plan.reduce((s, p) => s + p.y, 0) / plan.length;
  // Two normals to the edge; keep the one pointing away from the middle of the roof.
  let nx = b.y - a.y;
  let ny = -(b.x - a.x);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  if (nx * (mx - cx) + ny * (my - cy) < 0) {
    nx = -nx;
    ny = -ny;
  }
  // Plan x is east and y is south, so north is -y.
  const deg = (Math.atan2(nx, -ny) * 180) / Math.PI;
  return Math.round(((deg % 360) + 360) % 360);
}

/**
 * A face from corners clicked on the plan: its origin, size along the ridge
 * and down the slope, and the corners on the roof plane, for a given pitch
 * and facing.
 */
export function faceFromPlan(plan: readonly Point[], pitch: number, azimuth: number): { origin: Point; width: number; depth: number; outline: Point[] } {
  const cos = Math.cos(rad(pitch)) || 1;
  const a = rad(azimuth - 180);
  // Turn the plan so the ridge runs left-right with the gutter at the bottom.
  const turned = plan.map((q) => ({ x: q.x * Math.cos(a) + q.y * Math.sin(a), y: -q.x * Math.sin(a) + q.y * Math.cos(a) }));
  const xs = turned.map((p) => p.x);
  const ys = turned.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    origin: { x: r2(cx * Math.cos(a) - cy * Math.sin(a)), y: r2(cx * Math.sin(a) + cy * Math.cos(a)) },
    width: Math.max(0.1, r2(maxX - minX)),
    depth: Math.max(0.1, r2((maxY - minY) / cos)),
    outline: turned.map((p) => ({ x: r2(p.x - minX), y: r2((p.y - minY) / cos) })),
  };
}

/**
 * Change a face's pitch or facing while keeping where its corners are on the
 * plan (a drawn roof stays over the same part of the photo).
 */
export function reorientFace<S extends FacePlacement>(s: S, pitch: number, azimuth: number): S {
  const plan = facePolygon(s).map((p) => roofToPlan(s, p));
  const f = faceFromPlan(plan, pitch, azimuth);
  return { ...s, pitch, azimuth, origin: f.origin, width: f.width, depth: f.depth, outline: f.outline, insetLeft: 0, insetRight: 0 };
}
