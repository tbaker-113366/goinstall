/// <reference types="google.maps" />
"use client";

import { useEffect, useRef, useState } from "react";
import { loadMaps } from "./plan-map";

/**
 * Google's photorealistic 3D view of the site, for looking at the roof from
 * any angle (pitch, chimneys, trees). It's a look-only view: panels are
 * placed on the plan. Needs the Map Tiles API on the browser key.
 */
export function View3D({
  apiKey,
  centre,
  className,
}: {
  apiKey: string;
  centre: { lat: number; lng: number };
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  const { lat, lng } = centre;
  useEffect(() => {
    let cancelled = false;
    let el: HTMLElement | null = null;
    loadMaps(apiKey)
      .then(async () => {
        const { Map3DElement } = (await google.maps.importLibrary(
          "maps3d",
        )) as google.maps.Maps3DLibrary;
        if (cancelled || !host.current) return;
        const m = new Map3DElement({
          center: { lat, lng, altitude: 0 },
          range: 60,
          tilt: 65,
          heading: 0,
        });
        // Newer versions need the imagery mode set, or they show nothing 3D.
        (m as unknown as { mode?: string }).mode = "SATELLITE";
        m.setAttribute("mode", "SATELLITE");
        m.style.width = "100%";
        m.style.height = "100%";
        host.current.appendChild(m);
        el = m;
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
      el?.remove();
    };
  }, [apiKey, lat, lng]);

  return (
    <div className={className}>
      {error ? (
        <p className="p-4 text-[13px] text-warning-text">
          The 3D view couldn&rsquo;t load ({error}). It needs the Map Tiles API
          turned on for the browser key in Google Cloud.
        </p>
      ) : (
        <>
          <p className="absolute top-3 left-1/2 z-10 max-w-[70%] -translate-x-1/2 rounded-lg bg-card/95 px-3 py-1.5 text-center text-[12px] text-ink-2 shadow">
            Drag to move, right-drag (or Ctrl-drag) to tilt and turn.
            Google&rsquo;s 3D covers most towns and cities; elsewhere the roof
            shows flat.
          </p>
          <div
            ref={host}
            role="img"
            aria-label="3D view of the site. Drag to turn it, scroll to zoom."
            className="size-full"
          />
        </>
      )}
    </div>
  );
}
