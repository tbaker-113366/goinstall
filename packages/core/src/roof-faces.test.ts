import { describe, expect, it } from "vitest";
import { faceArea, faceFromPlan, facePolygon, gutterAzimuth, planToRoof, polygonArea, reorientFace, roofToPlan } from "./roof-faces";

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 1);
  expect(a.y).toBeCloseTo(b.y, 1);
};

describe("gutterAzimuth", () => {
  // Plan: x east, y south. A 8 m × 4 m roof seen from above.
  const box = (first: [number, number], second: [number, number]) => {
    const pts = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 4 },
      { x: 0, y: 4 },
    ];
    const i = pts.findIndex((p) => p.x === first[0] && p.y === first[1]);
    const rot = [...pts.slice(i), ...pts.slice(0, i)];
    return rot[1]!.x === second[0] && rot[1]!.y === second[1] ? rot : [rot[0]!, ...rot.slice(1).reverse()];
  };
  it("faces out from the first edge drawn", () => {
    expect(gutterAzimuth(box([0, 4], [8, 4]))).toBe(180); // gutter along the south side
    expect(gutterAzimuth(box([8, 0], [0, 0]))).toBe(0); // north side
    expect(gutterAzimuth(box([8, 0], [8, 4]))).toBe(90); // east side
    expect(gutterAzimuth(box([0, 4], [0, 0]))).toBe(270); // west side
  });
});

describe("faceFromPlan", () => {
  it("a south-facing rectangle keeps its plan corners and gets its sloping depth", () => {
    const plan = [
      { x: -4, y: 2 },
      { x: 4, y: 2 },
      { x: 4, y: -2 },
      { x: -4, y: -2 },
    ];
    const f = faceFromPlan(plan, 60, 180);
    expect(f.origin).toEqual({ x: 0, y: 0 });
    expect(f.width).toBe(8);
    expect(f.depth).toBe(8); // 4 m on plan at 60° is 8 m up the slope
    const face = { ...f, pitch: 60, azimuth: 180 };
    f.outline.forEach((p, i) => close(roofToPlan(face, p), plan[i]!));
    expect(faceArea(face)).toBeCloseTo(64);
  });
  it("round-trips an odd shape at an angle", () => {
    const plan = [
      { x: 3, y: 5 },
      { x: 9, y: 2 },
      { x: 7, y: -2 },
      { x: 4, y: -1 },
      { x: 1, y: 1 },
    ];
    const az = gutterAzimuth(plan);
    const f = faceFromPlan(plan, 35, az);
    const face = { ...f, pitch: 35, azimuth: az };
    f.outline.forEach((p, i) => close(roofToPlan(face, p), plan[i]!));
    plan.forEach((q, i) => close(planToRoof(face, q), f.outline[i]!));
    // Sloping area is the plan area divided by cos(pitch).
    expect(faceArea(face)).toBeCloseTo(polygonArea(plan) / Math.cos((35 * Math.PI) / 180), 0);
  });
});

describe("facePolygon and reorientFace", () => {
  it("uses the outline when there is one, else the trapezoid", () => {
    expect(facePolygon({ width: 8, depth: 5, insetLeft: 1, insetRight: 2 })).toEqual([
      { x: 1, y: 0 },
      { x: 6, y: 0 },
      { x: 8, y: 5 },
      { x: 0, y: 5 },
    ]);
    expect(facePolygon({ width: 8, depth: 5, outline: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] })).toHaveLength(3);
  });
  it("keeps the corners in place on the plan when the pitch changes", () => {
    const s = { origin: { x: 2, y: 3 }, width: 8, depth: 5, pitch: 35, azimuth: 200 };
    const before = facePolygon(s).map((p) => roofToPlan(s, p));
    const t = reorientFace(s, 45, 200);
    expect(t.depth).toBeGreaterThan(s.depth);
    facePolygon(t).map((p) => roofToPlan(t, p)).forEach((p, i) => close(p, before[i]!));
  });
});
