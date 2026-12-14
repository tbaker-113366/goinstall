"use client";

import { useEffect, useState } from "react";

const QUARTERS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

/**
 * True when the picture has real detail. Google sends a flat grey "no
 * imagery" picture where it has nothing sharper, and that would hide the
 * photo underneath.
 */
async function hasDetail(url: string): Promise<boolean> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return true;
  g.drawImage(img, 0, 0, 32, 32);
  const d = g.getImageData(0, 0, 32, 32).data;
  let sum = 0;
  let sq = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
    sum += v;
    sq += v * v;
  }
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sq / n - mean * mean)) > 6;
}

/**
 * The site photo in plan metres: Google's zoom-20 picture, with the four
 * zoom-21 quarters (twice as sharp) laid over it where Google has them.
 */
export function AerialTiles({ url, widthM }: { url: string; widthM: number }) {
  const [sharp, setSharp] = useState<{ key: string; href: string }[]>([]);

  useEffect(() => {
    let cancelled = false;
    // Hidden from the fake Google used in tests, whose picture is a single pixel.
    if (url.startsWith("data:")) return;
    const join = url.includes("?") ? "&" : "?";
    Promise.all(
      QUARTERS.map(async ([dx, dy]) => {
        const href = `${url}${join}z=21&dx=${dx}&dy=${dy}`;
        try {
          return (await hasDetail(href)) ? { key: `${dx},${dy}`, href } : null;
        } catch {
          return null;
        }
      }),
    ).then(
      (tiles) =>
        !cancelled &&
        setSharp(
          tiles.filter((t): t is { key: string; href: string } => t !== null),
        ),
    );
    return () => {
      cancelled = true;
      setSharp([]);
    };
  }, [url]);

  const q = widthM / 2;
  return (
    <g pointerEvents="none">
      <image
        href={url}
        x={-widthM / 2}
        y={-widthM / 2}
        width={widthM}
        height={widthM}
      />
      {sharp.map((t) => {
        const [dx, dy] = t.key.split(",").map(Number) as [number, number];
        return (
          <image
            key={t.key}
            href={t.href}
            x={dx < 0 ? -q : 0}
            y={dy < 0 ? -q : 0}
            width={q}
            height={q}
          />
        );
      })}
    </g>
  );
}
