import { describe, expect, it } from "vitest";
import { buildFluxGrid, buildPhotoGrid, decodeFluxValues, encodeFluxValues, faceToPlan, fluxAt, latLngToUtm, panelFlux, panelYearlyKwh, planToLatLng, sunColour, utmZoneOfEpsg, type Raster } from "./solar-flux";

describe("latLngToUtm", () => {
  it("matches known points", () => {
    const eq = latLngToUtm(0, 3, 31);
    expect(eq.e).toBeCloseTo(500000, 3);
    expect(eq.n).toBeCloseTo(0, 3);
    // London (Charing Cross area) in zone 30U: about 699316 E, 5710164 N.
    const ldn = latLngToUtm(51.5074, -0.1278, 30);
    expect(Math.abs(ldn.e - 699316)).toBeLessThan(3);
    expect(Math.abs(ldn.n - 5710164)).toBeLessThan(3);
  });
  it("reads UTM zones from EPSG codes", () => {
    expect(utmZoneOfEpsg(32630)).toEqual({ zone: 30, south: false });
    expect(utmZoneOfEpsg(32733)).toEqual({ zone: 33, south: true });
    expect(utmZoneOfEpsg(27700)).toBeNull();
  });
});

describe("planToLatLng", () => {
  it("is the inverse of the designer's east/south metres", () => {
    const o = { lat: 51.45, lng: -2.59 };
    const p = planToLatLng(o, { x: 10, y: 20 });
    expect(p.lat).toBeLessThan(o.lat); // south
    expect(p.lng).toBeGreaterThan(o.lng); // east
    const R = 6378137;
    expect(((p.lng - o.lng) * Math.PI * R * Math.cos((o.lat * Math.PI) / 180)) / 180).toBeCloseTo(10, 6);
    expect((-(p.lat - o.lat) * Math.PI * R) / 180).toBeCloseTo(20, 6);
  });
});

describe("faceToPlan", () => {
  it("places a south-facing face's corners around its centre, shortened by the pitch", () => {
    const f = { origin: { x: 0, y: 0 }, width: 8, depth: 4, pitch: 60, azimuth: 180 };
    const near = faceToPlan(f, { x: 0, y: 0 });
    expect(near.x).toBeCloseTo(-4);
    expect(near.y).toBeCloseTo(-1);
    const far = faceToPlan(f, { x: 8, y: 4 });
    expect(far.x).toBeCloseTo(4);
    expect(far.y).toBeCloseTo(1);
  });
  it("turns with the facing (west-facing: the ridge runs north–south)", () => {
    const p = faceToPlan({ origin: { x: 0, y: 0 }, width: 8, depth: 4, pitch: 0, azimuth: 270 }, { x: 8, y: 2 });
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(4);
  });
});

describe("flux grid and panels", () => {
  const origin = { lat: 51.45, lng: -2.59 };
  const utm = { zone: 30, south: false };
  const c = latLngToUtm(origin.lat, origin.lng, 30);
  // A 40 m square raster at 0.5 m around the site: flux rises from west (600) to east (1000).
  const size = 80;
  const left = c.e - 20;
  const top = c.n + 20;
  const flux: Raster = { width: size, height: size, left, top, pixelWidth: 0.5, pixelHeight: 0.5, values: Array.from({ length: size * size }, (_, i) => 600 + ((i % size) / (size - 1)) * 400) };
  // Only the middle 20 m is roof; one hole of no data.
  const maskValues = Array.from({ length: size * size }, (_, i) => (Math.abs((i % size) - 40) < 20 && Math.abs(Math.floor(i / size) - 40) < 20 ? 1 : 0));
  const mask: Raster = { ...flux, values: maskValues };
  flux.values = (flux.values as number[]).map((v, i) => (i === 40 * size + 40 ? -9999 : v));
  const g = buildFluxGrid(flux, mask, utm, origin, { minX: -12, minY: -12, maxX: 12, maxY: 12 }, 0.5);

  it("keeps roof cells only, with the best spot near the sunny edge", () => {
    expect(g.cols).toBe(48);
    expect(fluxAt(g, { x: -11.5, y: 0 })).toBeNull(); // off the roof
    expect(fluxAt(g, { x: 0.2, y: 0.2 })).toBeNull(); // no data
    const west = fluxAt(g, { x: -8, y: 0 })!;
    const east = fluxAt(g, { x: 8, y: 0 })!;
    expect(east).toBeGreaterThan(west);
    expect(g.best).toBeGreaterThanOrEqual(east - 20);
    expect(g.best).toBeLessThanOrEqual(1000);
  });

  it("averages a panel and estimates its yearly output", () => {
    const face = { origin: { x: 0, y: 0 }, width: 16, depth: 8, pitch: 0, azimuth: 180 };
    const westPanel = panelFlux(g, face, { x: 1, y: 2, w: 1, h: 1.7 })!;
    const eastPanel = panelFlux(g, face, { x: 14, y: 2, w: 1, h: 1.7 })!;
    expect(eastPanel).toBeGreaterThan(westPanel);
    expect(panelYearlyKwh(1000, 440)).toBe(440);
    // A panel hanging off the roof has no figure.
    expect(panelFlux(g, { ...face, origin: { x: 30, y: 30 } }, { x: 1, y: 1, w: 1, h: 1.7 })).toBeNull();
  });

  it("stores the grid compactly", () => {
    expect(decodeFluxValues(encodeFluxValues(g.values))).toEqual(g.values);
  });
});

describe("sunColour", () => {
  it("goes from slate in shade to orange at the best spot", () => {
    expect(sunColour(1)).toBe("rgb(240,120,20)");
    expect(sunColour(0.6)).toBe("rgb(255,236,153)");
    expect(sunColour(0)).toBe("rgb(120,130,160)");
  });
});

describe("buildPhotoGrid", () => {
  it("puts the photo's colours at the right plan positions", () => {
    const origin = { lat: 51.4545, lng: -2.5879 };
    const { e, n } = latLngToUtm(origin.lat, origin.lng, 30);
    // 40 m square at 0.1 m: red west of the centre, blue east.
    const size = 400;
    const values = new Uint8Array(size * size * 3);
    for (let r = 0; r < size; r++)
      for (let c = 0; c < size; c++) {
        const i = (r * size + c) * 3;
        if (c < size / 2) values[i] = 200;
        else values[i + 2] = 200;
      }
    const rgb = { width: size, height: size, left: e - 20, top: n + 20, pixelWidth: 0.1, pixelHeight: 0.1, values };
    const g = buildPhotoGrid(rgb, { zone: 30, south: false }, origin, { minX: -10, minY: -10, maxX: 10, maxY: 10 }, 0.5)!;
    expect(g.cols).toBe(40);
    const at = (x: number, y: number) => {
      const c = Math.floor((x - g.x0) / g.cell);
      const r = Math.floor((y - g.y0) / g.cell);
      return Array.from(g.rgba.slice((r * g.cols + c) * 4, (r * g.cols + c) * 4 + 4));
    };
    expect(at(-5, 0)).toEqual([200, 0, 0, 255]);
    expect(at(5, 3)).toEqual([0, 0, 200, 255]);
  });

  it("gives up when the photo doesn't cover the area", () => {
    const rgb = { width: 2, height: 2, left: 0, top: 0, pixelWidth: 0.1, pixelHeight: 0.1, values: new Uint8Array(12) };
    expect(buildPhotoGrid(rgb, { zone: 30, south: false }, { lat: 51.45, lng: -2.58 }, { minX: -5, minY: -5, maxX: 5, maxY: 5 })).toBeNull();
  });
});
