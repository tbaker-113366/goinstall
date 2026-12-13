import { describe, expect, it } from "vitest";
import { writeArrayBuffer } from "geotiff";
import { fetchSunlightLayers, readGeoTiff } from "./solar-layers";

function tiff(values: number[], width: number, height: number) {
  return writeArrayBuffer(values, {
    width,
    height,
    ModelPixelScale: [0.25, 0.25, 0],
    ModelTiepoint: [0, 0, 0, 527000, 5700000, 0],
    GTModelTypeGeoKey: 1,
    GTRasterTypeGeoKey: 1,
    ProjectedCSTypeGeoKey: 32630,
  }) as ArrayBuffer;
}

describe("readGeoTiff", () => {
  it("reads the grid position, pixel size, projection and values", async () => {
    const r = await readGeoTiff(tiff([1, 2, 3, 4, 5, 6], 3, 2));
    expect(r).toMatchObject({ width: 3, height: 2, left: 527000, top: 5700000, pixelWidth: 0.25, pixelHeight: 0.25, epsg: 32630 });
    expect(Array.from(r.values)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe("fetchSunlightLayers", () => {
  it("asks for the annual flux layers and downloads both files with the key", async () => {
    const urls: string[] = [];
    const fake = (async (url: string) => {
      urls.push(url);
      if (url.includes("dataLayers:get"))
        return new Response(JSON.stringify({ annualFluxUrl: "https://solar.googleapis.com/v1/geoTiff:get?id=flux", maskUrl: "https://solar.googleapis.com/v1/geoTiff:get?id=mask", imageryQuality: "HIGH", imageryDate: { year: 2024, month: 6, day: 3 } }));
      return new Response(tiff([9, 9, 9, 9], 2, 2));
    }) as typeof fetch;
    const out = await fetchSunlightLayers({ apiKey: "k", fetch: fake }, { lat: 51.45, lng: -2.59 }, 40);
    expect(out.status).toBe("ok");
    if (out.status !== "ok") return;
    expect(out.imageryDate).toBe("2024-06-03");
    expect(urls[0]).toContain("view=IMAGERY_AND_ANNUAL_FLUX_LAYERS");
    expect(urls[0]).toContain("radiusMeters=40");
    expect(urls.slice(1).every((u) => u.endsWith("&key=k"))).toBe(true);
    expect(out.flux.epsg).toBe(32630);
  });
  it("reports no coverage", async () => {
    const fake = (async () => new Response(JSON.stringify({ error: { status: "NOT_FOUND", message: "x" } }), { status: 404 })) as unknown as typeof fetch;
    expect(await fetchSunlightLayers({ apiKey: "k", fetch: fake }, { lat: 0, lng: 0 }, 40)).toEqual({ status: "no_coverage" });
  });
});
