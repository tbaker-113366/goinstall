"use client";

import {
  autoAssignStrings,
  autoFill,
  faceArea,
  faceFromPlan,
  facePolygon,
  gutterAzimuth,
  planToRoof,
  reorientFace,
  roofToPlan,
  decodeFluxValues,
  panelFlux,
  panelYearlyKwh,
  sunColour,
  type FluxGrid,
  CABLE_KINDS,
  CABLE_LABELS,
  cableLength,
  distance,
  drawnStrings,
  EMPTY_MARKUP,
  evaluateSolarDesign,
  extendPanels,
  fillArea,
  movePanel,
  formatPence,
  MARKER_CODES,
  MARKER_KINDS,
  MARKER_LABELS,
  matchInverter,
  panelsInArea,
  rectFits,
  type CableKind,
  type DesignSettings,
  type InverterSpecs,
  type MarkerKind,
  type McsYieldRow,
  type McsZoneRow,
  type PanelSpecs,
  type Point,
  type SelfConsumptionRow,
  type SiteMarkup,
  type StringPlan,
} from "@goinstall/core";
import {
  AlertTriangle,
  Cable,
  Check,
  Download,
  Grid2x2,
  Images,
  MapPin,
  Box,
  Sun,
  CloudSun,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  OctagonX,
  Plus,
  Ruler,
  Sparkles,
  Spline,
  Triangle,
  X,
  Zap,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Select } from "@/components/ui/input";
import {
  saveSolarDesignAction,
  type SolarDesignPayload,
} from "@/lib/actions/design";
import {
  loadSitePhotoAction,
  loadSunlightAction,
  relocateSiteAction,
} from "@/lib/actions/site";
import type { SitePhoto, StoredSunlight } from "@/lib/sunlight";
import { AddressSearch } from "./address-search";
import { cn, timeAgo } from "@/lib/utils";
import { SitePlanCard, StringsCard, type PlanItem } from "./designer-cards";
import { PanelPicker } from "./panel-picker";
import { PLAN_EXTENT_M, PlanMap } from "./plan-map";
import { View3D } from "./view-3d";
import { AerialTiles } from "./aerial-tiles";
import { CABLE_COLOURS, MARKER_COLOURS, stringColour } from "./plan-style";

type Segment = SolarDesignPayload["segments"][number];
type PanelRef = { seg: string; i: number };
type Tool =
  | "select"
  | "panels"
  | "strings"
  | "obstruction"
  | "draw"
  | "measure"
  | "cable"
  | "mark";
/** Tools that draw on the whole plan rather than on a roof. */
const PLAN_TOOLS: readonly Tool[] = ["draw", "measure", "cable", "mark"];

export interface CatalogueOption {
  id: string;
  name: string;
  specs: Record<string, number | boolean | string>;
  sellPence: number | null;
  best: {
    supplierName: string;
    costPence: number | null;
    inStock: boolean;
  } | null;
}

export interface SolarDesignerProps {
  projectId: string;
  initial: SolarDesignPayload & {
    version: number | null;
    savedAt: string | null;
  };
  saved: {
    pvgisKwh: number | null;
    pvgisMonthly: number[] | null;
    googleKwh: number | null;
    imageryDate: string | null;
  } | null;
  roofStatus: string;
  aerial: { url: string; widthM: number } | null;
  /** Google's detected roof faces, offered as a starting point; designs start empty. */
  googleSegments?: Segment[];
  /** Site centre, for the live Google map. */
  position: { lat: number; lng: number } | null;
  /** Browser key for the Maps JavaScript API (referrer-restricted); without it the static aerial image is used. */
  mapsBrowserKey: string | null;
  /** Postcode search needs the server-side Google key. */
  canSearch: boolean;
  /** Google's message when it refused the address or roof lookup (key, API or billing settings). */
  googleError?: string | null;
  /** Google's sunlight map for this site, when loaded in the last 30 days. */
  sunlight?: StoredSunlight | null;
  /** Google's sharp aerial photo, when stored (it's fetched on first open otherwise). */
  sitePhoto?: SitePhoto | null;
  panels: CatalogueOption[];
  inverters: CatalogueOption[];
  batteries: CatalogueOption[];
  rules: {
    yields: McsYieldRow[] | null;
    zones: McsZoneRow[] | null;
    selfConsumption: SelfConsumptionRow[] | null;
    settings: DesignSettings;
  };
  survey: {
    occupancy: string | null;
    annualUsageKwh: number | null;
    phases: 1 | 3;
  };
  tariff: { unitRatePence: number; exportRatePence: number } | null;
  postcode: string;
  hasEv: boolean;
  photos: { url: string; label: string }[];
}

const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const FACING = [
  "north",
  "north-east",
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
];
const facing = (az: number) =>
  FACING[Math.round((((az % 360) + 360) % 360) / 45) % 8]!;
const cosd = (deg: number) => Math.cos((deg * Math.PI) / 180) || 1;
const polygonOf = (s: Segment) => facePolygon(s);
/** A face's corners on the plan. */
const planCorners = (s: Segment) => facePolygon(s).map((p) => roofToPlan(s, p));
const nextRoofId = (segments: Segment[]) => {
  const ids = new Set(segments.map((s) => s.id));
  return (
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").find((l) => !ids.has(l)) ??
    `R${segments.length + 1}`
  );
};
const MAX_ZOOM = 16;
const segTransform = (s: Segment) =>
  `translate(${s.origin.x} ${s.origin.y}) rotate(${s.azimuth - 180}) translate(${-s.width / 2} ${(-s.depth * cosd(s.pitch)) / 2}) scale(1 ${cosd(s.pitch)})`;
const pct = (f: number | null) =>
  f === null ? "—" : `${Math.round(f * 100)}%`;
const uid = () => Math.random().toString(36).slice(2, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;
const metres = (n: number) => `${n < 10 ? r2(n) : Math.round(n * 10) / 10} m`;

/** Client coordinates to an SVG element's own coordinate system. */
function toLocal(el: SVGGraphicsElement, clientX: number, clientY: number) {
  const ctm = el.getScreenCTM();
  if (!ctm) return null;
  const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
  return { x: p.x, y: p.y };
}

/** A string plan covering every string number used on the plan; null when nothing is wired. */
function normalisePlan(
  segments: Segment[],
  plan: StringPlan | null,
  mpptCount: number,
): StringPlan | null {
  const max = Math.max(
    0,
    ...segments.flatMap((s) => s.panels.map((p) => p.s ?? 0)),
  );
  if (!max) return null;
  return {
    strings: Array.from(
      { length: max },
      (_, i) =>
        plan?.strings[i] ?? { mppt: Math.min(i + 1, Math.max(1, mpptCount)) },
    ),
  };
}

export function SolarDesigner(props: SolarDesignerProps) {
  const router = useRouter();
  const [segments, setSegments] = useState<Segment[]>(props.initial.segments);
  const [roofSource, setRoofSource] = useState(props.initial.roofSource);
  const [googleSegments, setGoogleSegments] = useState(
    props.googleSegments ?? [],
  );
  const [panelId, setPanelId] = useState<string | null>(
    props.initial.panelProductId ?? props.panels[0]?.id ?? null,
  );
  const [inverterChoice, setInverterChoice] = useState<string>(
    props.initial.inverterProductId ?? "auto",
  );
  const [batteryId, setBatteryId] = useState<string | null>(
    props.initial.batteryProductId,
  );
  const [batteryCount, setBatteryCount] = useState(
    props.initial.batteryCount || 1,
  );
  const [markup, setMarkup] = useState<SiteMarkup>(
    props.initial.siteMarkup ?? EMPTY_MARKUP,
  );
  const [planStrings, setPlanStrings] = useState<StringPlan | null>(
    props.initial.stringPlan ?? null,
  );
  const [selectedSeg, setSelectedSeg] = useState<string | null>(
    props.initial.segments.find((s) => s.used)?.id ?? null,
  );
  // Selected panels: one (to move, rotate) or many (to remove, or put on a string).
  const [picked, setPicked] = useState<PanelRef[]>([]);
  const selectedPanel = picked.length === 1 ? picked[0]! : null;
  const setSelectedPanel = (p: PanelRef | null) => setPicked(p ? [p] : []);
  const pickedKeys = useMemo(
    () => new Set(picked.map((p) => `${p.seg}:${p.i}`)),
    [picked],
  );
  // Drag-and-drop of one placed panel (Select tool).
  const [panelMove, setPanelMove] = useState<{
    seg: string;
    i: number;
    from: Point;
    to: Point;
  } | null>(null);
  const [selectedItem, setSelectedItem] = useState<PlanItem>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [activeString, setActiveString] = useState(1);
  const [cableKind, setCableKind] = useState<CableKind>("dc");
  const [markerKind, setMarkerKind] = useState<MarkerKind>("meter_box");
  // In-progress gestures: a drag on a roof or the plan, and a cable being drawn.
  const [drag, setDrag] = useState<{
    kind: "fill" | "wire" | "measure" | "pick" | "extend";
    seg?: string;
    from: Point;
    to: Point;
    /** extend: the panel being copied; pick: add to the current selection. */
    source?: number;
    add?: boolean;
  } | null>(null);
  const [draft, setDraft] = useState<Point[] | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [shading, setShading] = useState(false);
  const [sunOn, setSunOn] = useState(false);
  const [photo, setPhoto] = useState<SitePhoto | null>(props.sitePhoto ?? null);
  // "none": Google has no sharp photo here; "loading" while it's fetched.
  const [photoState, setPhotoState] = useState<"idle" | "loading" | "none">(
    "idle",
  );
  const [sunData, setSunData] = useState<StoredSunlight | null>(
    props.sunlight ?? null,
  );
  const [sunLoading, setSunLoading] = useState(false);
  const sunGrid = useMemo<(FluxGrid & { imageryDate: string | null }) | null>(
    () =>
      sunData ? { ...sunData, values: decodeFluxValues(sunData.values) } : null,
    [sunData],
  );
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panStart = useRef<{
    x: number;
    y: number;
    cx: number;
    cy: number;
    k: number;
  } | null>(null);
  /** Space held: dragging anywhere pans, as in drawing apps. */
  const spaceDown = useRef(false);
  /** Corners clicked so far while drawing a roof (plan metres). */
  const [roofDraft, setRoofDraft] = useState<Point[] | null>(null);
  const [cornerMove, setCornerMove] = useState<{
    seg: string;
    i: number;
  } | null>(null);
  const [full, setFull] = useState(false);
  const [pickPanel, setPickPanel] = useState(false);
  // Full screen is remembered on this device; the page behind doesn't scroll while it's open.
  useEffect(() => {
    try {
      if (window.localStorage.getItem("designer-full") === "1") setFull(true);
    } catch {}
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem("designer-full", full ? "1" : "0");
    } catch {}
    if (!full) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, [full]);
  const [message, setMessage] = useState<string | null>(null);
  const [save, setSave] = useState<{
    state: "idle" | "saving" | "saved" | "error";
    at: string | null;
    version: number | null;
    error?: string;
  }>({
    state: props.initial.version ? "saved" : "idle",
    at: props.initial.savedAt,
    version: props.initial.version,
  });
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [position, setPosition] = useState(props.position);
  const [aerial, setAerial] = useState(props.aerial);
  const [roofStatus, setRoofStatus] = useState(props.roofStatus);
  const [mapError, setMapError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const firstRender = useRef(true);

  const panel = props.panels.find((p) => p.id === panelId) ?? null;
  const panelSize =
    panel?.specs.width_mm && panel.specs.height_mm
      ? {
          width: Number(panel.specs.width_mm) / 1000,
          height: Number(panel.specs.height_mm) / 1000,
        }
      : null;
  const setback = props.rules.settings.edgeSetbackM;
  const totalPanels = segments
    .filter((s) => s.used)
    .reduce((n, s) => n + s.panels.length, 0);
  const kWp = panel?.specs.watts_peak
    ? (totalPanels * Number(panel.specs.watts_peak)) / 1000
    : 0;
  const autoInverter = useMemo(
    () =>
      matchInverter(
        props.inverters.map((i) => ({ ...i, specs: i.specs as InverterSpecs })),
        kWp,
        { battery: Boolean(batteryId) },
      ),
    [props.inverters, kWp, batteryId],
  );
  const inverterId =
    inverterChoice === "auto" ? (autoInverter?.id ?? null) : inverterChoice;
  const inverter = props.inverters.find((i) => i.id === inverterId) ?? null;
  const battery = props.batteries.find((b) => b.id === batteryId) ?? null;
  const mpptCount = inverter?.specs.mppt_count
    ? Number(inverter.specs.mppt_count)
    : null;
  const stringPlan = useMemo(
    () => normalisePlan(segments, planStrings, mpptCount ?? 1),
    [segments, planStrings, mpptCount],
  );
  const wired = useMemo(
    () => drawnStrings(segments, stringPlan),
    [segments, stringPlan],
  );

  const result = useMemo(
    () =>
      evaluateSolarDesign({
        arrays: segments
          .filter((s) => s.used)
          .map((s) => ({
            id: s.id,
            label: s.label,
            pitch: s.pitch,
            azimuth: s.azimuth,
            panelCount: s.panels.length,
            shadeFactor: s.shadeFactor,
          })),
        panel: panel ? { specs: panel.specs as PanelSpecs } : null,
        inverter: inverter ? { specs: inverter.specs as InverterSpecs } : null,
        battery: battery
          ? {
              usableKwh: Number(
                battery.specs.usable_kwh ?? battery.specs.capacity_kwh ?? 0,
              ),
              count: batteryCount,
            }
          : null,
        postcode: props.postcode,
        phases: props.survey.phases,
        survey: {
          occupancy: props.survey.occupancy,
          annualUsageKwh: props.survey.annualUsageKwh,
        },
        tariff: props.tariff,
        hasEv: props.hasEv,
        wired,
        rules: props.rules,
      }),
    [
      segments,
      panel,
      inverter,
      battery,
      batteryCount,
      props.postcode,
      props.survey,
      props.tariff,
      props.hasEv,
      props.rules,
      wired,
    ],
  );

  const payload: SolarDesignPayload = useMemo(
    () => ({
      roofSource,
      segments,
      panelProductId: panelId,
      inverterProductId: inverterId,
      batteryProductId: batteryId,
      batteryCount: batteryId ? batteryCount : 0,
      siteMarkup: markup,
      stringPlan,
    }),
    [
      roofSource,
      segments,
      panelId,
      inverterId,
      batteryId,
      batteryCount,
      markup,
      stringPlan,
    ],
  );

  // Autosave: each change becomes a new version, a moment after editing stops.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSave((s) => ({ ...s, state: "saving" }));
    const t = setTimeout(async () => {
      const r = await saveSolarDesignAction(props.projectId, payload);
      if (r.error) setSave((s) => ({ ...s, state: "error", error: r.error }));
      else {
        setSave({
          state: "saved",
          at: r.savedAt ?? new Date().toISOString(),
          version: r.version ?? null,
        });
        router.refresh();
      }
    }, 1200);
    return () => clearTimeout(t);
  }, [payload, props.projectId, router]);

  const flash = useCallback((m: string) => {
    setMessage(m);
    setTimeout(() => setMessage((cur) => (cur === m ? null : cur)), 4000);
  }, []);

  const updateSeg = (id: string, fn: (s: Segment) => Segment) =>
    setSegments((all) => all.map((s) => (s.id === id ? fn(s) : s)));
  const seg = segments.find((s) => s.id === selectedSeg) ?? null;
  const updateMarkup = useCallback(
    (fn: (m: SiteMarkup) => SiteMarkup) => setMarkup(fn),
    [],
  );

  function chooseTool(t: Tool) {
    setTool(t);
    setDraft(null);
    setRoofDraft(null);
    setHover(null);
    setDrag(null);
    setSelectedPanel(null);
  }

  const noPanelMessage = () =>
    panel
      ? "The chosen panel needs its width and height in Settings › Products."
      : "Choose a panel first: search for one under Equipment.";
  function fill(s: Segment) {
    if (!panelSize) {
      if (!panel) setPickPanel(true);
      return flash(noPanelMessage());
    }
    if (setback == null)
      return flash(
        "Set the panel edge setback in Settings › Design rules before auto-filling.",
      );
    const placed = autoFill(polygonOf(s), panelSize, {
      setback,
      landscape: s.landscape,
      obstructions: s.obstructions,
    });
    updateSeg(s.id, (x) => ({
      ...x,
      panels: placed.map((p) => ({
        x: Math.round(p.x * 1000) / 1000,
        y: Math.round(p.y * 1000) / 1000,
        w: p.w,
        h: p.h,
      })),
      used: true,
    }));
    flash(`${placed.length} panels placed on ${s.label}.`);
  }

  function autoAssign() {
    if (!panel || !inverter)
      return flash("Choose a panel and an inverter first.");
    const r = autoAssignStrings(
      segments,
      panel.specs as PanelSpecs,
      inverter.specs as InverterSpecs,
      { minDesignTempC: props.rules.settings.minDesignTempC },
    );
    if (!r.ok) return flash(r.missing);
    setSegments(r.arrays);
    setPlanStrings(r.plan);
    flash(
      `Wired into ${r.plan.strings.length} string${r.plan.strings.length === 1 ? "" : "s"}.`,
    );
  }

  // --- Roof gestures: click or drag with Panels (fill) and Strings (wire). ---
  const dragEl = useRef<SVGPolygonElement | null>(null);
  function onSegmentDown(e: React.PointerEvent<SVGPolygonElement>, s: Segment) {
    const local = toLocal(e.currentTarget, e.clientX, e.clientY);
    if (!local) return;
    setSelectedSeg(s.id);
    if (e.button !== 0) return;
    if (tool === "select") {
      // Drag a box across the roof to select panels (Shift or Ctrl adds to the selection).
      e.currentTarget.setPointerCapture?.(e.pointerId);
      dragEl.current = e.currentTarget;
      setDrag({
        kind: "pick",
        seg: s.id,
        from: local,
        to: local,
        add: e.shiftKey || e.ctrlKey || e.metaKey,
      });
    } else if (tool === "panels" || tool === "strings") {
      if (tool === "panels" && !panelSize) {
        if (!panel) setPickPanel(true);
        return flash(noPanelMessage());
      }
      e.currentTarget.setPointerCapture?.(e.pointerId);
      dragEl.current = e.currentTarget;
      // Pressing on a placed panel and dragging adds copies of it in a line or block.
      const on =
        tool === "panels"
          ? s.panels.findIndex(
              (p) =>
                local.x >= p.x &&
                local.x <= p.x + p.w &&
                local.y >= p.y &&
                local.y <= p.y + p.h,
            )
          : -1;
      setDrag({
        kind: tool === "strings" ? "wire" : on >= 0 ? "extend" : "fill",
        seg: s.id,
        from: local,
        to: local,
        source: on >= 0 ? on : undefined,
      });
    } else if (tool === "obstruction") {
      const o = {
        x: Math.round((local.x - 0.4) * 20) / 20,
        y: Math.round((local.y - 0.4) * 20) / 20,
        w: 0.8,
        h: 0.8,
        label: "Chimney",
      };
      const sb = setback ?? 0;
      updateSeg(s.id, (x) => ({
        ...x,
        obstructions: [...x.obstructions, o],
        panels: x.panels.filter(
          (p) =>
            !(
              p.x < o.x + o.w + sb &&
              p.x + p.w + sb > o.x &&
              p.y < o.y + o.h + sb &&
              p.y + p.h + sb > o.y
            ),
        ),
      }));
      chooseTool("select");
    }
  }
  function onSegmentMove(e: React.PointerEvent<SVGPolygonElement>) {
    if (!drag?.seg || !dragEl.current) return;
    const local = toLocal(dragEl.current, e.clientX, e.clientY);
    if (local) setDrag({ ...drag, to: local });
  }
  function onSegmentUp(s: Segment) {
    const d = drag;
    setDrag(null);
    dragEl.current = null;
    if (!d || d.seg !== s.id) return;
    const click =
      Math.abs(d.to.x - d.from.x) < 0.25 && Math.abs(d.to.y - d.from.y) < 0.25;
    if (d.kind === "pick") {
      const hit = click
        ? []
        : panelsInArea(s.panels, d).map((i) => ({ seg: s.id, i }));
      if (!d.add) return setPicked(hit);
      const have = new Set(picked.map((p) => `${p.seg}:${p.i}`));
      return setPicked([
        ...picked,
        ...hit.filter((p) => !have.has(`${p.seg}:${p.i}`)),
      ]);
    }
    if (d.kind === "extend") {
      const src = d.source != null ? s.panels[d.source] : undefined;
      if (click || !src) return;
      const placed = extendPanels(polygonOf(s), src, d.to, {
        setback: setback ?? 0,
        obstructions: s.obstructions,
        existing: s.panels,
      });
      if (!placed.length)
        return flash(
          "No room for more panels there (edge setback, other panels or obstructions).",
        );
      updateSeg(s.id, (x) => ({
        ...x,
        panels: [...x.panels, ...placed],
        used: true,
      }));
      return flash(
        `${placed.length} panel${placed.length === 1 ? "" : "s"} added to ${s.label.split(" · ")[0]}.`,
      );
    }
    if (d.kind === "fill" && panelSize) {
      if (click) {
        const w = s.landscape ? panelSize.height : panelSize.width;
        const h = s.landscape ? panelSize.width : panelSize.height;
        const r = {
          x: Math.round((d.from.x - w / 2) * 20) / 20,
          y: Math.round((d.from.y - h / 2) * 20) / 20,
          w,
          h,
        };
        const clash = [...s.panels, ...s.obstructions].some(
          (o) =>
            r.x < o.x + o.w &&
            r.x + r.w > o.x &&
            r.y < o.y + o.h &&
            r.y + r.h > o.y,
        );
        if (clash || !rectFits(r, polygonOf(s), setback ?? 0))
          return flash(
            "A panel doesn't fit there (edge setback, another panel or an obstruction).",
          );
        updateSeg(s.id, (x) => ({
          ...x,
          panels: [...x.panels, r],
          used: true,
        }));
        return;
      }
      const placed = fillArea(polygonOf(s), d, panelSize, {
        setback: setback ?? 0,
        landscape: s.landscape,
        obstructions: s.obstructions,
        existing: s.panels,
      });
      if (!placed.length)
        return flash(
          "No panels fit in that area (edge setback, other panels or obstructions).",
        );
      updateSeg(s.id, (x) => ({
        ...x,
        panels: [...x.panels, ...placed],
        used: true,
      }));
      flash(
        `${placed.length} panel${placed.length === 1 ? "" : "s"} added to ${s.label.split(" · ")[0]}.`,
      );
    } else if (d.kind === "wire") {
      const hit = click
        ? s.panels.flatMap((p, i) =>
            d.from.x >= p.x &&
            d.from.x <= p.x + p.w &&
            d.from.y >= p.y &&
            d.from.y <= p.y + p.h
              ? [i]
              : [],
          )
        : panelsInArea(s.panels, d);
      if (!hit.length) return;
      // A click on a panel already on this string takes it off; otherwise panels join the active string.
      const off = click && s.panels[hit[0]!]!.s === activeString;
      updateSeg(s.id, (x) => ({
        ...x,
        panels: x.panels.map((p, i) =>
          hit.includes(i) ? { ...p, s: off ? null : activeString } : p,
        ),
      }));
    }
  }

  /** Move a placed panel; false (and a message) when it won't fit there. */
  function tryMove(
    segId: string,
    i: number,
    by: { dx: number; dy: number },
  ): boolean {
    const s = segments.find((x) => x.id === segId);
    if (!s) return false;
    const moved = movePanel(polygonOf(s), s.panels, i, by, {
      setback: setback ?? 0,
      obstructions: s.obstructions,
    });
    if (!moved) {
      flash(
        "The panel doesn't fit there (edge setback, another panel or an obstruction).",
      );
      return false;
    }
    updateSeg(segId, (x) => ({
      ...x,
      panels: x.panels.map((q, j) => (j === i ? moved : q)),
    }));
    return true;
  }

  /** Move one corner of a roof to a plan point; panels that no longer fit come off. */
  function moveCorner(segId: string, i: number, q: Point) {
    updateSeg(segId, (x) => {
      const outline = facePolygon(x);
      const at = planToRoof(x, q);
      outline[i] = { x: r2(at.x), y: r2(at.y) };
      const next = { ...x, outline, insetLeft: 0, insetRight: 0 };
      return {
        ...next,
        panels: x.panels.filter((p) => rectFits(p, outline, setback ?? 0)),
      };
    });
  }

  // --- Plan gestures: draw roof, measure, cable, mark. ---
  const planPoint = (e: { clientX: number; clientY: number }) =>
    svgRef.current ? toLocal(svgRef.current, e.clientX, e.clientY) : null;
  /** Snap cable points to a marker within 0.6 m, so a run starts and ends on the equipment. */
  const snap = (p: Point) => {
    const m = markup.markers.find((k) => distance(k, p) < 0.6);
    return m ? { x: m.x, y: m.y } : { x: r2(p.x), y: r2(p.y) };
  };
  function finishCable(points: Point[] | null) {
    setDraft(null);
    setHover(null);
    if (!points || points.length < 2) return;
    const id = uid();
    setMarkup((m) => ({
      ...m,
      cables: [
        ...m.cables,
        { id, kind: cableKind, points, extraM: 0, label: "" },
      ],
    }));
    setSelectedItem({ type: "cable", id });
    flash(
      `${CABLE_LABELS[cableKind]} cable added: ${cableLength({ points, extraM: 0 })} m on the plan. Add drops and loops under Site plan.`,
    );
  }
  /** Snap a roof corner to a corner of another roof within 30 cm, so neighbouring faces meet. */
  const snapCorner = (p: Point): Point => {
    const near = segments
      .flatMap(planCorners)
      .find((c) => distance(c, p) < 0.3);
    return near ? { x: r2(near.x), y: r2(near.y) } : { x: r2(p.x), y: r2(p.y) };
  };
  /** Turn the clicked corners into a roof face; the first edge drawn is the gutter. */
  function finishRoof(points: Point[] | null) {
    setRoofDraft(null);
    setHover(null);
    if (!points || points.length < 3)
      return flash("Click at least three corners to draw a roof.");
    const pitch = 35;
    const azimuth = gutterAzimuth(points);
    const f = faceFromPlan(points, pitch, azimuth);
    const id = nextRoofId(segments);
    const s: Segment = {
      id,
      label: `Roof ${id} · ${facing(azimuth)}`,
      pitch,
      azimuth,
      origin: f.origin,
      width: f.width,
      depth: f.depth,
      outline: f.outline,
      insetLeft: 0,
      insetRight: 0,
      panels: [],
      obstructions: [],
      landscape: false,
      shadeFactor: 1,
      used: true,
      sunshineHours: null,
      suggestedPanels: null,
    };
    setSegments((all) => [...all, s]);
    setRoofSource((src) => (segments.length ? src : "drawn"));
    setSelectedSeg(id);
    chooseTool("select");
    flash(
      `Roof ${id} added, facing ${facing(azimuth)} at ${pitch}°. Check the pitch, then press Fill panels.`,
    );
  }
  function onPlanDown(e: React.PointerEvent<SVGRectElement>) {
    const p = planPoint(e);
    if (!p) return;
    if (tool === "draw") {
      const q = snapCorner(p);
      // Clicking the first corner again closes the roof.
      if (
        roofDraft &&
        roofDraft.length >= 3 &&
        distance(roofDraft[0]!, q) < 0.4
      )
        return finishRoof(roofDraft);
      setRoofDraft((d) =>
        !d ? [q] : distance(d[d.length - 1]!, q) < 0.05 ? d : [...d, q],
      );
    } else if (tool === "measure") {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDrag({ kind: "measure", from: p, to: p });
    } else if (tool === "cable") {
      const q = snap(p);
      setDraft((d) => {
        if (!d) return [q];
        const last = d[d.length - 1]!;
        return distance(last, q) < 0.05 ? d : [...d, q];
      });
    } else if (tool === "mark") {
      const id = uid();
      setMarkup((m) => ({
        ...m,
        markers: [
          ...m.markers,
          { id, kind: markerKind, x: r2(p.x), y: r2(p.y), note: "" },
        ],
      }));
      setSelectedItem({ type: "marker", id });
      chooseTool("select");
      flash(
        `${MARKER_LABELS[markerKind]} marked. Drag it to adjust, or add a note under Site plan.`,
      );
    }
  }
  function onPlanMove(e: React.PointerEvent<SVGRectElement>) {
    const p = planPoint(e);
    if (!p) return;
    if (drag?.kind === "measure") setDrag({ ...drag, to: p });
    else if (tool === "cable" && draft) setHover(snap(p));
    else if (tool === "draw" && roofDraft) setHover(snapCorner(p));
  }
  function onPlanUp() {
    if (drag?.kind !== "measure") return;
    const d = drag;
    setDrag(null);
    if (distance(d.from, d.to) < 0.2) return;
    const id = uid();
    setMarkup((m) => ({
      ...m,
      measurements: [
        ...m.measurements,
        {
          id,
          a: { x: r2(d.from.x), y: r2(d.from.y) },
          b: { x: r2(d.to.x), y: r2(d.to.y) },
        },
      ],
    }));
    setSelectedItem({ type: "measurement", id });
  }

  // Keyboard: Enter finishes a cable, Escape cancels the current gesture.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.key === " ") {
        spaceDown.current = true;
        if (
          e.target === document.body ||
          svgRef.current?.contains(e.target as Node)
        )
          e.preventDefault();
        return;
      }
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        picked.length &&
        !roofDraft &&
        !draft
      ) {
        e.preventDefault();
        return removePicked();
      }
      if (e.key === "Escape") {
        setPicked([]);
        if (draft) setDraft(null);
        else if (roofDraft) setRoofDraft(null);
        else if (tool !== "select") chooseTool("select");
        else if (full) setFull(false);
        setDrag(null);
        setHover(null);
      } else if (e.key === "Enter" && draft) finishCable(draft);
      else if (e.key === "Enter" && roofDraft) finishRoof(roofDraft);
      else if (e.key === "Backspace" && roofDraft)
        setRoofDraft((d) => (d && d.length > 1 ? d.slice(0, -1) : null));
      else if (
        selectedPanel &&
        tool === "select" &&
        e.key.startsWith("Arrow")
      ) {
        // The keyboard alternative to dragging a panel: 10 cm a press, 50 cm with Shift.
        e.preventDefault();
        const step = e.shiftKey ? 0.5 : 0.1;
        const by = {
          dx: e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0,
          dy: e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0,
        };
        tryMove(selectedPanel.seg, selectedPanel.i, by);
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") spaceDown.current = false;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  });

  /** Take every selected panel off the roofs. */
  function removePicked() {
    const n = picked.length;
    setSegments((all) =>
      all.map((x) =>
        picked.some((p) => p.seg === x.id)
          ? {
              ...x,
              panels: x.panels.filter(
                (_, j) => !pickedKeys.has(`${x.id}:${j}`),
              ),
            }
          : x,
      ),
    );
    setPicked([]);
    flash(`${n} panel${n === 1 ? "" : "s"} removed.`);
  }

  /** Put the selected panels on a string (null: take them off their string). */
  function stringPicked(n: number | null) {
    setSegments((all) =>
      all.map((x) =>
        picked.some((p) => p.seg === x.id)
          ? {
              ...x,
              panels: x.panels.map((q, j) =>
                pickedKeys.has(`${x.id}:${j}`) ? { ...q, s: n } : q,
              ),
            }
          : x,
      ),
    );
    if (n) setActiveString(n);
    flash(
      n
        ? `${picked.length} panel${picked.length === 1 ? "" : "s"} on string ${n}.`
        : `${picked.length} panel${picked.length === 1 ? "" : "s"} taken off their string.`,
    );
  }

  function moveMarker(id: string, p: Point) {
    setMarkup((m) => ({
      ...m,
      markers: m.markers.map((k) =>
        k.id === id ? { ...k, x: r2(p.x), y: r2(p.y) } : k,
      ),
    }));
  }

  async function runSearch(
    search: string,
    place?: { placeId: string; sessionToken: string },
  ) {
    if (searching) return;
    setSearching(true);
    const r = await relocateSiteAction(props.projectId, search, place);
    setSearching(false);
    if (r.error || !r.position) return flash(r.error ?? "Nothing found.");
    setPosition(r.position);
    setSunData(null);
    setSunOn(false);
    setPhoto(null);
    setAerial({
      url: `/api/maps/aerial/${props.projectId}?at=${r.position.lat.toFixed(6)},${r.position.lng.toFixed(6)}`,
      widthM: r.aerialWidthM!,
    });
    setRoofStatus(r.roofStatus ?? "error");
    const found = r.segments ?? [];
    setGoogleSegments(found);
    flash(
      `Moved to ${search.trim()}. Click each corner of a roof face to draw it${found.length ? `, or use Google's ${found.length} roof outline${found.length === 1 ? "" : "s"} under Roof faces` : ""}.`,
    );
  }

  // Fetch Google's sharp photo (with the sunlight map, one billed call kept
  // 30 days) the first time the site is opened, or after it moves.
  const photoFor = useRef<string | null>(null);
  useEffect(() => {
    if (photo || !props.canSearch || !position) return;
    const key = `${position.lat},${position.lng}`;
    if (photoFor.current === key) return;
    photoFor.current = key;
    let cancelled = false;
    setPhotoState("loading");
    void loadSitePhotoAction(props.projectId).then((r) => {
      if (cancelled) return;
      if (r.photo) {
        setPhoto(r.photo);
        setPhotoState("idle");
      } else setPhotoState("none");
      if (r.sunlight) setSunData((cur) => cur ?? r.sunlight!);
    });
    return () => {
      cancelled = true;
      photoFor.current = null;
    };
  }, [photo, position, props.canSearch, props.projectId]);

  async function toggleSunlight(on: boolean) {
    if (!on || sunData) return setSunOn(on);
    if (!segments.length)
      return flash(
        "Add a roof first: the sunlight map covers the roofs on the plan.",
      );
    const xs = segments.flatMap((s) => [
      s.origin.x - Math.max(s.width, s.depth),
      s.origin.x + Math.max(s.width, s.depth),
    ]);
    const ys = segments.flatMap((s) => [
      s.origin.y - Math.max(s.width, s.depth),
      s.origin.y + Math.max(s.width, s.depth),
    ]);
    setSunLoading(true);
    const r = await loadSunlightAction(props.projectId, {
      minX: Math.min(...xs) - 2,
      minY: Math.min(...ys) - 2,
      maxX: Math.max(...xs) + 2,
      maxY: Math.max(...ys) + 2,
    });
    setSunLoading(false);
    if (r.error || !r.sunlight)
      return flash(r.error ?? "The sunlight map couldn't be loaded.");
    setSunData(r.sunlight);
    if (r.photo) setPhoto(r.photo);
    setSunOn(true);
  }
  const sunWatts = Number(panel?.specs.watts_peak) || 0;
  /** Each panel's sunlight: flux (kWh/kW/yr), share of the best spot, yearly kWh. */
  const panelSun = useMemo(() => {
    if (!sunGrid || !sunOn) return null;
    const out = new Map<
      string,
      { flux: number; share: number; kwh: number | null }
    >();
    for (const s of segments)
      s.panels.forEach((p, i) => {
        const f = panelFlux(sunGrid, s, p);
        if (f !== null)
          out.set(`${s.id}:${i}`, {
            flux: f,
            share: f / sunGrid.best,
            kwh: sunWatts ? panelYearlyKwh(f, sunWatts) : null,
          });
      });
    return out;
  }, [sunGrid, sunOn, segments, sunWatts]);
  const sunSummary = useMemo(() => {
    if (!panelSun || !panelSun.size) return null;
    const v = [...panelSun.values()];
    return {
      count: v.length,
      avgShare: v.reduce((a, b) => a + b.share, 0) / v.length,
      kwh: sunWatts ? v.reduce((a, b) => a + (b.kwh ?? 0), 0) : null,
      low: v.filter((x) => x.share < 0.8).length,
    };
  }, [panelSun, sunWatts]);
  const heatmap = useMemo(() => {
    if (!sunGrid || !sunOn || typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = sunGrid.cols;
    c.height = sunGrid.rows;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    const img = ctx.createImageData(sunGrid.cols, sunGrid.rows);
    sunGrid.values.forEach((v, i) => {
      if (!v) return;
      const [r, g, b] = sunColour(v / sunGrid.best)
        .match(/\d+/g)!
        .map(Number);
      img.data.set([r!, g!, b!, 200], i * 4);
    });
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }, [sunGrid, sunOn]);

  // The photo canvas zooms much further than Google's live map, so it's the
  // default; the live map is there to look around (or when there's no photo).
  const [liveMap, setLiveMap] = useState(!props.aerial);
  const useMap = Boolean(
    liveMap && props.mapsBrowserKey && position && !mapError,
  );
  const can3d = Boolean(props.mapsBrowserKey && position);
  const [view3d, setView3d] = useState(false);
  function beginPan(e: React.PointerEvent<Element>) {
    const svg = svgRef.current;
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    svg.setPointerCapture?.(e.pointerId);
    panStart.current = {
      x: e.clientX,
      y: e.clientY,
      cx: pan.x,
      cy: pan.y,
      k: vs / Math.min(box.width, box.height),
    };
  }
  // The wheel handler reads the current view through a ref (it's attached once).
  const viewRef = useRef({
    zoom: 1,
    pan: { x: 0, y: 0 },
    size: 30,
    cx: 0,
    cy: 0,
  });
  // Mouse wheel and pinch zoom in on the spot under the pointer; two-finger
  // trackpad scrolling moves the photo. A non-passive listener, so the page
  // doesn't scroll as well.
  useEffect(() => {
    const el = svgRef.current;
    if (useMap || !el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const v = viewRef.current;
      const k = v.size / v.zoom / Math.min(box.width, box.height);
      const wheel =
        e.deltaMode !== 0 ||
        (e.deltaX === 0 &&
          Math.abs(e.deltaY) >= 50 &&
          Number.isInteger(e.deltaY));
      if (!e.ctrlKey && !wheel) {
        setPan({ x: v.pan.x + e.deltaX * k, y: v.pan.y + e.deltaY * k });
        return;
      }
      const factor = e.ctrlKey
        ? Math.exp(-e.deltaY * 0.01)
        : e.deltaY < 0
          ? 1.2
          : 1 / 1.2;
      const z = Math.max(0.5, Math.min(MAX_ZOOM, v.zoom * factor));
      // Keep the plan point under the pointer where it is.
      const mx = e.clientX - box.left - box.width / 2;
      const my = e.clientY - box.top - box.height / 2;
      const k2 = v.size / z / Math.min(box.width, box.height);
      const px = v.cx + v.pan.x + mx * k;
      const py = v.cy + v.pan.y + my * k;
      setZoom(z);
      setPan({ x: px - mx * k2 - v.cx, y: py - my * k2 - v.cy });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [useMap, full, view3d]);
  // View for the static image: the aerial tile, or the area around the roofs on a plain grid.
  const view = useMemo(() => {
    if (aerial) return { cx: 0, cy: 0, size: aerial.widthM };
    if (!segments.length) return { cx: 0, cy: 0, size: 30 };
    const xs = segments.flatMap((s) => [
      s.origin.x - s.width,
      s.origin.x + s.width,
    ]);
    const ys = segments.flatMap((s) => [
      s.origin.y - s.depth,
      s.origin.y + s.depth,
    ]);
    return {
      cx: (Math.min(...xs) + Math.max(...xs)) / 2,
      cy: (Math.min(...ys) + Math.max(...ys)) / 2,
      size: Math.max(
        20,
        Math.max(...xs) - Math.min(...xs) + 8,
        Math.max(...ys) - Math.min(...ys) + 8,
      ),
    };
  }, [aerial, segments]);
  const vs = view.size / zoom;
  const cx = view.cx + pan.x;
  const cy = view.cy + pan.y;
  viewRef.current = { zoom, pan, size: view.size, cx: view.cx, cy: view.cy };
  const cover = useMap
    ? { x: -PLAN_EXTENT_M, y: -PLAN_EXTENT_M, size: PLAN_EXTENT_M * 2 }
    : { x: cx - view.size * 2, y: cy - view.size * 2, size: view.size * 4 };
  const maxSun = Math.max(1, ...segments.map((s) => s.sunshineHours ?? 0));
  const g99 = result.connection?.form === "G99";
  const savedLabel =
    save.state === "saving"
      ? "Saving…"
      : save.state === "error"
        ? `Not saved: ${save.error}`
        : save.at
          ? `Saved ${timeAgo(save.at)}`
          : "Not saved yet";
  const live = (on: boolean) => (on ? "visiblePainted" : "none");
  const roofTool =
    tool === "panels" || tool === "strings" || tool === "obstruction";
  const maxString = Math.max(0, ...wired.strings.map((s) => s.n));
  const fillPreview = useMemo(() => {
    if (drag?.kind === "extend") {
      const s = segments.find((x) => x.id === drag.seg);
      const src = s && drag.source != null ? s.panels[drag.source] : undefined;
      return s && src
        ? extendPanels(polygonOf(s), src, drag.to, {
            setback: setback ?? 0,
            obstructions: s.obstructions,
            existing: s.panels,
          })
        : null;
    }
    if (drag?.kind !== "fill" || !panelSize) return null;
    const s = segments.find((x) => x.id === drag.seg);
    return s
      ? fillArea(polygonOf(s), drag, panelSize, {
          setback: setback ?? 0,
          landscape: s.landscape,
          obstructions: s.obstructions,
          existing: s.panels,
        })
      : null;
  }, [drag, panelSize, segments, setback]);

  const tools: {
    key: Tool | "autofill";
    label: string;
    /** Shorter label under the icon on the tool rail. */
    short?: string;
    icon: typeof MousePointer2;
  }[] = [
    { key: "select", label: "Select", icon: MousePointer2 },
    { key: "autofill", label: "Fill panels", short: "Fill", icon: Zap },
    { key: "panels", label: "Panels", icon: Grid2x2 },
    { key: "strings", label: "Strings", icon: Spline },
    {
      key: "obstruction",
      label: "Obstruction",
      short: "Obstacle",
      icon: OctagonX,
    },
    { key: "draw", label: "Draw roof", icon: Triangle },
    { key: "measure", label: "Measure", icon: Ruler },
    { key: "cable", label: "Cable", icon: Cable },
    { key: "mark", label: "Mark", icon: MapPin },
  ];
  const hint: Partial<Record<Tool, string>> = {
    panels:
      "Click a roof to place a panel, drag across it to fill an area, or press on a panel and drag to add copies in a line or block.",
    strings:
      "Click panels, or drag across them, to put them on the chosen string. Click a panel again to take it off.",
    obstruction: "Click a roof to add an obstruction.",
    draw: "Click each corner of the roof face. Start with the two gutter corners (the bottom edge): that sets which way it faces. Click the first corner again, double-click or press Enter to finish.",
    measure: "Drag between two points to measure.",
    cable:
      "Click to add points along the route; double-click or press Enter to finish. Points snap to markers.",
    mark: "Choose what to mark, then click the map.",
  };

  const plan = (
    <>
      <rect
        x={cover.x}
        y={cover.y}
        width={cover.size}
        height={cover.size}
        fill={useMap ? "transparent" : "#dce5d2"}
        pointerEvents={useMap ? "none" : "visiblePainted"}
        style={!useMap ? { cursor: "grab" } : undefined}
        onPointerDown={(e) => {
          // Drag the background to move the photo (drawing tools have their own layer on top).
          if (useMap) return;
          if (!(e.shiftKey || e.ctrlKey || e.metaKey)) setPicked([]);
          beginPan(e);
        }}
      />
      {!useMap &&
        (aerial ? (
          <AerialTiles url={aerial.url} widthM={aerial.widthM} />
        ) : (
          <g opacity={0.35} pointerEvents="none">
            {Array.from({ length: 41 }, (_, i) => i - 20).map((i) => (
              <g key={i}>
                <line
                  x1={view.cx + i * 2}
                  y1={view.cy - 40}
                  x2={view.cx + i * 2}
                  y2={view.cy + 40}
                  stroke="#98a2b3"
                  strokeWidth={0.03}
                />
                <line
                  x1={view.cx - 40}
                  y1={view.cy + i * 2}
                  x2={view.cx + 40}
                  y2={view.cy + i * 2}
                  stroke="#98a2b3"
                  strokeWidth={0.03}
                />
              </g>
            ))}
          </g>
        ))}
      {!useMap && photo && (
        <image
          href={`/api/projects/${props.projectId}/design/photo?v=${encodeURIComponent(photo.fetchedAt)}`}
          x={photo.x0}
          y={photo.y0}
          width={photo.width}
          height={photo.height}
          preserveAspectRatio="none"
          pointerEvents="none"
          data-testid="site-photo"
        />
      )}
      {heatmap && sunGrid && (
        <image
          href={heatmap}
          x={sunGrid.x0}
          y={sunGrid.y0}
          width={sunGrid.cols * sunGrid.cell}
          height={sunGrid.rows * sunGrid.cell}
          preserveAspectRatio="none"
          style={{ imageRendering: "pixelated" }}
          opacity={0.75}
          pointerEvents="none"
          data-testid="sunlight-map"
        />
      )}
      {segments.map((s) => {
        const sel = s.id === selectedSeg;
        const sun = s.sunshineHours ? s.sunshineHours / maxSun : s.shadeFactor;
        return (
          <g key={s.id} transform={segTransform(s)}>
            <polygon
              points={polygonOf(s)
                .map((p) => `${p.x},${p.y}`)
                .join(" ")}
              fill={
                sunOn && sunGrid
                  ? "rgba(255,255,255,0.04)"
                  : shading
                    ? `rgba(220,104,3,${0.15 + (1 - sun) * 0.6})`
                    : s.used
                      ? "rgba(185,168,152,0.7)"
                      : "rgba(185,168,152,0.4)"
              }
              stroke={sel ? "#0B7A62" : "#8b7b6c"}
              strokeWidth={sel ? 0.12 : 0.05}
              strokeDasharray={sel ? "0.35 0.2" : undefined}
              pointerEvents={live(tool === "select" || roofTool)}
              onPointerDown={(e) => onSegmentDown(e, s)}
              onPointerMove={onSegmentMove}
              onPointerUp={() => onSegmentUp(s)}
              onPointerCancel={() => setDrag(null)}
            />
            {s.obstructions.map((o, i) => (
              <rect
                key={`o${i}`}
                x={o.x}
                y={o.y}
                width={o.w}
                height={o.h}
                fill="#8b7b6c"
                stroke="#DC6803"
                strokeWidth={0.06}
                strokeDasharray="0.15 0.1"
                pointerEvents="none"
              />
            ))}
            {s.panels.map((p, i) => {
              const on = pickedKeys.has(`${s.id}:${i}`);
              const dragging = panelMove?.seg === s.id && panelMove.i === i;
              const by = dragging
                ? {
                    dx: panelMove.to.x - panelMove.from.x,
                    dy: panelMove.to.y - panelMove.from.y,
                  }
                : null;
              const fits = by
                ? movePanel(polygonOf(s), s.panels, i, by, {
                    setback: setback ?? 0,
                    obstructions: s.obstructions,
                  }) !== null
                : true;
              const ps = panelSun?.get(`${s.id}:${i}`);
              return (
                <g key={i} pointerEvents={live(tool === "select")}>
                  <rect
                    x={by ? p.x + by.dx : p.x}
                    y={by ? p.y + by.dy : p.y}
                    width={p.w}
                    height={p.h}
                    fill={ps ? sunColour(ps.share) : "#1f2a44"}
                    opacity={dragging ? 0.8 : 1}
                    data-sun={ps ? Math.round(ps.share * 100) : undefined}
                    stroke={
                      !fits
                        ? "#D92D20"
                        : on
                          ? "#ffffff"
                          : p.s
                            ? stringColour(p.s)
                            : "#5b6b8c"
                    }
                    strokeWidth={on || dragging ? 0.12 : p.s ? 0.09 : 0.03}
                    style={
                      tool === "select"
                        ? { cursor: dragging ? "grabbing" : "grab" }
                        : undefined
                    }
                    onPointerDown={(e) => {
                      if (tool !== "select" || e.button !== 0) return;
                      e.stopPropagation();
                      const at = toLocal(e.currentTarget, e.clientX, e.clientY);
                      if (!at) return;
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      setSelectedSeg(s.id);
                      setPanelMove({ seg: s.id, i, from: at, to: at });
                    }}
                    onPointerMove={(e) => {
                      if (!dragging) return;
                      const at = toLocal(e.currentTarget, e.clientX, e.clientY);
                      if (at) setPanelMove({ ...panelMove, to: at });
                    }}
                    onPointerUp={(e) => {
                      if (!dragging) return;
                      setPanelMove(null);
                      const d = {
                        dx: panelMove.to.x - panelMove.from.x,
                        dy: panelMove.to.y - panelMove.from.y,
                      };
                      // Barely moved: a click, which selects the panel (Shift or Ctrl: adds or removes it).
                      if (Math.hypot(d.dx, d.dy) < 0.15) {
                        if (e.shiftKey || e.ctrlKey || e.metaKey)
                          return setPicked((all) =>
                            on
                              ? all.filter(
                                  (p) => !(p.seg === s.id && p.i === i),
                                )
                              : [...all, { seg: s.id, i }],
                          );
                        return setSelectedPanel(
                          on && picked.length === 1 ? null : { seg: s.id, i },
                        );
                      }
                      tryMove(s.id, i, d);
                      setSelectedPanel({ seg: s.id, i });
                    }}
                    onPointerCancel={() => setPanelMove(null)}
                  >
                    <title>{`${s.label} panel ${i + 1}${p.s ? `, string ${p.s}` : ""}${ps ? `, ${Math.round(ps.share * 100)}% of the best spot${ps.kwh !== null ? `, about ${ps.kwh} kWh a year` : ""}` : ""}`}</title>
                  </rect>
                  {panelSun && !dragging && (
                    // Undo the roof's slope squash so the label reads normally.
                    <g
                      transform={`translate(${p.x + p.w / 2} ${p.y + p.h / 2}) scale(1 ${1 / cosd(s.pitch)})`}
                      pointerEvents="none"
                    >
                      <text
                        y={ps?.kwh != null ? -0.06 : 0.09}
                        fontSize={Math.min(0.26, p.w / 4.2)}
                        fontWeight={700}
                        textAnchor="middle"
                        fill="#1d2433"
                      >
                        {ps
                          ? ps.kwh !== null
                            ? `${ps.kwh} kWh`
                            : `${Math.round(ps.share * 100)}%`
                          : "–"}
                      </text>
                      {ps?.kwh != null && (
                        <text
                          y={0.24}
                          fontSize={Math.min(0.22, p.w / 5)}
                          textAnchor="middle"
                          fill="#1d2433"
                        >
                          {Math.round(ps.share * 100)}%
                        </text>
                      )}
                    </g>
                  )}
                  {!panelSun &&
                    p.s &&
                    (tool === "strings" || wired.strings.length > 1) && (
                      <text
                        x={p.x + p.w / 2}
                        y={p.y + p.h / 2 + 0.18}
                        fontSize={0.5}
                        fontWeight={700}
                        textAnchor="middle"
                        fill={stringColour(p.s)}
                        pointerEvents="none"
                      >
                        {p.s}
                      </text>
                    )}
                </g>
              );
            })}
            {drag?.seg === s.id && (
              <>
                {fillPreview?.map((p, i) => (
                  <rect
                    key={`f${i}`}
                    x={p.x}
                    y={p.y}
                    width={p.w}
                    height={p.h}
                    fill="#1f2a44"
                    opacity={0.55}
                    pointerEvents="none"
                  />
                ))}
                {drag.kind !== "extend" && (
                  <rect
                    x={Math.min(drag.from.x, drag.to.x)}
                    y={Math.min(drag.from.y, drag.to.y)}
                    width={Math.abs(drag.to.x - drag.from.x)}
                    height={Math.abs(drag.to.y - drag.from.y)}
                    fill={
                      drag.kind === "wire"
                        ? `${stringColour(activeString)}33`
                        : drag.kind === "pick"
                          ? "rgba(46,144,250,0.15)"
                          : "rgba(255,255,255,0.12)"
                    }
                    stroke={
                      drag.kind === "wire"
                        ? stringColour(activeString)
                        : drag.kind === "pick"
                          ? "#2E90FA"
                          : "#ffffff"
                    }
                    strokeWidth={0.06}
                    strokeDasharray="0.25 0.15"
                    pointerEvents="none"
                    data-testid={drag.kind === "pick" ? "pick-box" : undefined}
                  />
                )}
              </>
            )}
          </g>
        );
      })}

      {markup.cables.map((c) => {
        const sel = selectedItem?.type === "cable" && selectedItem.id === c.id;
        const mid = c.points[Math.floor((c.points.length - 1) / 2)]!;
        const next = c.points[Math.floor((c.points.length - 1) / 2) + 1] ?? mid;
        const pts = c.points.map((p) => `${p.x},${p.y}`).join(" ");
        return (
          <g
            key={c.id}
            pointerEvents={live(tool === "select")}
            onPointerDown={() => setSelectedItem({ type: "cable", id: c.id })}
          >
            <polyline
              points={pts}
              fill="none"
              stroke="#ffffff"
              strokeWidth={sel ? 0.4 : 0.28}
              strokeLinejoin="round"
              strokeLinecap="round"
              opacity={0.9}
            />
            <polyline
              points={pts}
              fill="none"
              stroke={CABLE_COLOURS[c.kind]}
              strokeWidth={0.16}
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={c.kind === "data" ? "0.4 0.25" : undefined}
            >
              <title>{`${CABLE_LABELS[c.kind]} cable, ${cableLength(c)} m`}</title>
            </polyline>
            <PlanLabel
              x={(mid.x + next.x) / 2}
              y={(mid.y + next.y) / 2}
              text={`${CABLE_LABELS[c.kind]} ${cableLength(c)} m`}
              colour={CABLE_COLOURS[c.kind]}
            />
          </g>
        );
      })}
      {draft && (
        <g pointerEvents="none">
          <polyline
            points={[...draft, ...(hover ? [hover] : [])]
              .map((p) => `${p.x},${p.y}`)
              .join(" ")}
            fill="none"
            stroke={CABLE_COLOURS[cableKind]}
            strokeWidth={0.16}
            strokeDasharray="0.3 0.2"
            strokeLinecap="round"
          />
          {draft.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={0.18}
              fill="#ffffff"
              stroke={CABLE_COLOURS[cableKind]}
              strokeWidth={0.06}
            />
          ))}
          {hover && (
            <PlanLabel
              x={hover.x}
              y={hover.y - 0.8}
              text={metres(
                cableLength({ points: [...draft, hover], extraM: 0 }),
              )}
              colour={CABLE_COLOURS[cableKind]}
            />
          )}
        </g>
      )}

      {[
        ...markup.measurements,
        ...(drag?.kind === "measure"
          ? [{ id: "draft", a: drag.from, b: drag.to }]
          : []),
      ].map((m) => {
        const sel =
          selectedItem?.type === "measurement" && selectedItem.id === m.id;
        return (
          <g
            key={m.id}
            pointerEvents={live(tool === "select" && m.id !== "draft")}
            onPointerDown={() =>
              setSelectedItem({ type: "measurement", id: m.id })
            }
          >
            <line
              x1={m.a.x}
              y1={m.a.y}
              x2={m.b.x}
              y2={m.b.y}
              stroke="#101828"
              strokeWidth={sel ? 0.22 : 0.16}
              strokeLinecap="round"
            />
            <line
              x1={m.a.x}
              y1={m.a.y}
              x2={m.b.x}
              y2={m.b.y}
              stroke="#ffffff"
              strokeWidth={0.07}
              strokeDasharray="0.3 0.15"
            />
            {[m.a, m.b].map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={0.14}
                fill="#ffffff"
                stroke="#101828"
                strokeWidth={0.05}
              />
            ))}
            <PlanLabel
              x={(m.a.x + m.b.x) / 2}
              y={(m.a.y + m.b.y) / 2}
              text={metres(distance(m.a, m.b))}
              colour="#101828"
            />
          </g>
        );
      })}

      {markup.markers.map((m) => {
        const sel = selectedItem?.type === "marker" && selectedItem.id === m.id;
        const code = MARKER_CODES[m.kind];
        return (
          <g
            key={m.id}
            transform={`translate(${m.x} ${m.y})`}
            pointerEvents={live(tool === "select")}
            tabIndex={0}
            role="button"
            aria-label={`${MARKER_LABELS[m.kind]}${m.note ? `: ${m.note}` : ""}. Arrow keys move it, Delete removes it.`}
            className="cursor-grab outline-none"
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget as SVGGElement).setPointerCapture?.(e.pointerId);
              setSelectedItem({ type: "marker", id: m.id });
              setMoving(m.id);
            }}
            onPointerMove={(e) => {
              if (moving !== m.id) return;
              const p = planPoint(e);
              if (p) moveMarker(m.id, p);
            }}
            onPointerUp={() => setMoving(null)}
            onFocus={() => setSelectedItem({ type: "marker", id: m.id })}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 1 : 0.1;
              const d = {
                ArrowLeft: [-step, 0],
                ArrowRight: [step, 0],
                ArrowUp: [0, -step],
                ArrowDown: [0, step],
              }[e.key];
              if (d) {
                e.preventDefault();
                moveMarker(m.id, { x: m.x + d[0]!, y: m.y + d[1]! });
              } else if (e.key === "Delete" || e.key === "Backspace") {
                e.preventDefault();
                setMarkup((x) => ({
                  ...x,
                  markers: x.markers.filter((k) => k.id !== m.id),
                }));
                setSelectedItem(null);
              }
            }}
          >
            <circle
              r={0.75}
              fill="#ffffff"
              stroke={sel ? "#0B7A62" : MARKER_COLOURS[m.kind]}
              strokeWidth={sel ? 0.22 : 0.14}
            />
            <text
              y={code.length > 2 ? 0.2 : 0.24}
              fontSize={code.length > 2 ? 0.48 : 0.62}
              fontWeight={700}
              textAnchor="middle"
              fill={MARKER_COLOURS[m.kind]}
              pointerEvents="none"
            >
              {code}
            </text>
            <title>{`${MARKER_LABELS[m.kind]}${m.note ? `: ${m.note}` : ""}`}</title>
            {(m.note || sel) && (
              <PlanLabel
                x={0}
                y={1.4}
                text={
                  m.note
                    ? m.note.length > 28
                      ? `${m.note.slice(0, 27)}…`
                      : m.note
                    : MARKER_LABELS[m.kind]
                }
                colour={MARKER_COLOURS[m.kind]}
              />
            )}
          </g>
        );
      })}

      {/* The roof being drawn, corner by corner. */}
      {roofDraft && (
        <g pointerEvents="none" data-testid="roof-draft">
          <polygon
            points={[...roofDraft, ...(hover ? [hover] : [])]
              .map((q) => `${q.x},${q.y}`)
              .join(" ")}
            fill="rgba(11,122,98,0.18)"
            stroke="#0B7A62"
            strokeWidth={0.08}
            strokeLinejoin="round"
          />
          {roofDraft.length >= 2 && (
            <line
              x1={roofDraft[0]!.x}
              y1={roofDraft[0]!.y}
              x2={roofDraft[1]!.x}
              y2={roofDraft[1]!.y}
              stroke="#0B7A62"
              strokeWidth={0.22}
              strokeLinecap="round"
            />
          )}
          {roofDraft.map((q, i) => (
            <circle
              key={i}
              cx={q.x}
              cy={q.y}
              r={i === 0 && roofDraft.length >= 3 ? 0.32 : 0.2}
              fill={i === 0 ? "#0B7A62" : "#ffffff"}
              stroke="#0B7A62"
              strokeWidth={0.07}
            />
          ))}
        </g>
      )}
      {/* Corners of the chosen roof: drag (or focus and use the arrow keys) to reshape it. */}
      {tool === "select" &&
        seg &&
        planCorners(seg).map((c, i) => (
          <circle
            key={`corner-${seg.id}-${i}`}
            cx={c.x}
            cy={c.y}
            r={0.28}
            fill="#ffffff"
            stroke="#0B7A62"
            strokeWidth={0.09}
            tabIndex={0}
            role="button"
            aria-label={`${seg.label.split(" · ")[0]} corner ${i + 1}. Drag, or use the arrow keys, to move it`}
            data-testid="roof-corner"
            style={{ cursor: "move" }}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              setCornerMove({ seg: seg.id, i });
            }}
            onPointerMove={(e) => {
              if (cornerMove?.seg !== seg.id || cornerMove.i !== i) return;
              const q = planPoint(e);
              if (q) moveCorner(seg.id, i, q);
            }}
            onPointerUp={() => setCornerMove(null)}
            onPointerCancel={() => setCornerMove(null)}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 0.5 : 0.05;
              const d = {
                ArrowLeft: [-step, 0],
                ArrowRight: [step, 0],
                ArrowUp: [0, -step],
                ArrowDown: [0, step],
              }[e.key];
              if (!d) return;
              e.preventDefault();
              moveCorner(seg.id, i, { x: c.x + d[0]!, y: c.y + d[1]! });
            }}
          />
        ))}

      {/* Drawing tools take the pointer over the whole plan. */}
      {PLAN_TOOLS.includes(tool) && (
        <rect
          x={cover.x}
          y={cover.y}
          width={cover.size}
          height={cover.size}
          fill="transparent"
          pointerEvents="all"
          aria-hidden
          onPointerDown={onPlanDown}
          onPointerMove={onPlanMove}
          onPointerUp={onPlanUp}
          onDoubleClick={() =>
            tool === "cable"
              ? finishCable(draft)
              : tool === "draw" && roofDraft && roofDraft.length >= 3
                ? finishRoof(roofDraft)
                : undefined
          }
        />
      )}

      {!useMap && (
        // Scale bar: 5 m
        <g
          transform={`translate(${cx - vs / 2 + vs * 0.04} ${cy + vs / 2 - vs * 0.06}) scale(${1 / zoom})`}
          pointerEvents="none"
        >
          <rect
            x={-0.4}
            y={-1.2}
            width={5.8}
            height={1.8}
            rx={0.2}
            fill="#fff"
            opacity={0.9}
          />
          <line
            x1={0}
            y1={0}
            x2={5}
            y2={0}
            stroke="#101828"
            strokeWidth={0.08}
          />
          <text
            x={2.5}
            y={-0.4}
            fontSize={0.7}
            textAnchor="middle"
            fill="#101828"
          >
            5 m
          </text>
        </g>
      )}
    </>
  );
  const planLabel = `Roof plan with ${totalPanels} panels, ${markup.markers.length} markers and ${markup.cables.length} cables`;

  const railBtn = (active?: boolean) =>
    cn(
      "flex w-[60px] flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] leading-tight font-semibold text-ink-2 hover:bg-muted",
      active && "bg-accent-tint text-accent-strong hover:bg-accent-tint",
    );
  const canvasClass = full
    ? "relative min-h-[420px] flex-1 bg-[#dce5d2]"
    : "relative h-[calc(100dvh-320px)] min-h-[560px] bg-[#dce5d2]";

  return (
    <div
      className={
        full
          ? "fixed inset-0 z-50 grid gap-3 bg-surface-subtle p-3 lg:grid-cols-[1fr_380px]"
          : "grid items-start gap-5 lg:grid-cols-[1fr_360px]"
      }
    >
      <section
        aria-label="Roof layout"
        className={cn(
          "flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card",
          full && "h-[calc(100dvh-24px)]",
        )}
      >
        <div
          className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b px-4 py-2.5 text-sm"
          data-testid="designer-summary"
        >
          <span className="font-bold">Solar design</span>
          <span>
            <span className="font-semibold">{totalPanels}</span> panels
          </span>
          <span>
            <span className="font-semibold">{kWp.toFixed(2)}</span> kWp
          </span>
          <span>
            <span className="font-semibold">
              {result.annualKwh
                ? result.annualKwh.toLocaleString("en-GB")
                : "–"}
            </span>{" "}
            kWh a year
          </span>
          {photoState === "loading" && (
            <span className="text-ink-3">Loading sharp photo…</span>
          )}
          {full && <span className="ml-auto text-ink-3">{savedLabel}</span>}
        </div>
        {props.canSearch && (
          <AddressSearch searching={searching} onSearch={runSearch} />
        )}

        <div className={canvasClass}>
          {view3d && can3d ? (
            <View3D
              apiKey={props.mapsBrowserKey!}
              centre={position!}
              className="absolute inset-0"
            />
          ) : useMap ? (
            <PlanMap
              apiKey={props.mapsBrowserKey!}
              centre={position!}
              capture={tool !== "select"}
              svgRef={svgRef}
              label={planLabel}
              onFail={setMapError}
              className="absolute inset-0"
            >
              {plan}
            </PlanMap>
          ) : (
            <svg
              ref={svgRef}
              viewBox={`${cx - vs / 2} ${cy - vs / 2} ${vs} ${vs}`}
              preserveAspectRatio="xMidYMid meet"
              className={cn(
                "absolute inset-0 block size-full touch-none select-none",
                tool !== "select" && "cursor-crosshair",
              )}
              role="img"
              aria-label={planLabel}
              onPointerDownCapture={(e) => {
                // Right or middle button, or Space held: pan from anywhere, whatever the tool.
                if (e.button === 1 || e.button === 2 || spaceDown.current) {
                  e.preventDefault();
                  e.stopPropagation();
                  beginPan(e);
                }
              }}
              onPointerMove={(e) => {
                const st = panStart.current;
                if (st)
                  setPan({
                    x: st.cx - (e.clientX - st.x) * st.k,
                    y: st.cy - (e.clientY - st.y) * st.k,
                  });
              }}
              onPointerUp={() => (panStart.current = null)}
              onPointerCancel={() => (panStart.current = null)}
              onContextMenu={(e) => e.preventDefault()}
            >
              {plan}
            </svg>
          )}

          {/* Drawing tools down the left, like a drawing app. */}
          <div
            role="toolbar"
            aria-label="Design tools"
            aria-orientation="vertical"
            className="absolute top-3 left-3 z-20 flex max-h-[calc(100%-24px)] flex-col gap-0.5 overflow-y-auto rounded-xl border bg-card p-1 shadow-[0_4px_12px_rgba(16,24,40,0.12)]"
          >
            {tools.map((t) => {
              const active = t.key === tool;
              return (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={t.key === "autofill" ? undefined : active}
                  aria-label={t.label}
                  title={t.label}
                  onClick={() =>
                    t.key === "autofill"
                      ? seg
                        ? fill(seg)
                        : flash("Select a roof to fill with panels.")
                      : chooseTool(t.key)
                  }
                  className={railBtn(active)}
                >
                  <t.icon className="size-5" strokeWidth={1.75} aria-hidden />
                  <span aria-hidden>{t.short ?? t.label}</span>
                </button>
              );
            })}
          </div>

          {/* View and layer switches down the right. */}
          <div className="absolute top-3 right-3 z-20 flex flex-col items-center gap-2">
            {!useMap && !view3d && (
              <div
                className="flex size-12 flex-col items-center justify-center rounded-full border bg-card text-[11px] font-bold shadow-[0_1px_2px_rgba(16,24,40,0.06)]"
                aria-label="North is up"
              >
                <span>N</span>
                <span className="h-3.5 w-0.5 rounded bg-red-600" aria-hidden />
              </div>
            )}
            <div className="flex flex-col gap-0.5 rounded-xl border bg-card p-1 shadow-[0_4px_12px_rgba(16,24,40,0.12)]">
              <button
                type="button"
                onClick={() => setFull((f) => !f)}
                aria-pressed={full}
                aria-label={full ? "Exit full screen" : "Full screen"}
                title={full ? "Exit full screen (Esc)" : "Full screen"}
                className={railBtn(full)}
              >
                {full ? (
                  <Minimize2
                    className="size-5"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                ) : (
                  <Maximize2
                    className="size-5"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                )}
                <span aria-hidden>{full ? "Exit" : "Full screen"}</span>
              </button>
              {can3d && (
                <button
                  type="button"
                  aria-pressed={view3d}
                  aria-label={view3d ? "Back to plan" : "3D view"}
                  title="Google's 3D view of the site, to look around the roof"
                  onClick={() => setView3d((v) => !v)}
                  className={railBtn(view3d)}
                >
                  <Box className="size-5" strokeWidth={1.75} aria-hidden />
                  <span aria-hidden>3D</span>
                </button>
              )}
              {props.mapsBrowserKey && position && props.aerial && (
                <button
                  type="button"
                  aria-pressed={liveMap}
                  aria-label="Live Google map"
                  title="Google's live map: look around the area, or switch map type. Zooms less far than the photo."
                  onClick={() => {
                    setView3d(false);
                    setLiveMap((v) => !v);
                  }}
                  className={railBtn(liveMap && !view3d)}
                >
                  <MapIcon className="size-5" strokeWidth={1.75} aria-hidden />
                  <span aria-hidden>Map</span>
                </button>
              )}
              <label
                className={cn(railBtn(shading), "relative cursor-pointer")}
                title="Show shade on the roofs"
              >
                <input
                  type="checkbox"
                  checked={shading}
                  onChange={(e) => setShading(e.target.checked)}
                  aria-label="Shading"
                  className="absolute inset-0 cursor-pointer appearance-none rounded-lg opacity-0"
                />
                <CloudSun className="size-5" strokeWidth={1.75} aria-hidden />
                <span aria-hidden>Shading</span>
              </label>
              {(props.canSearch || sunData) && (
                <label
                  className={cn(railBtn(sunOn), "relative cursor-pointer")}
                  title="Colour each panel by the sunlight it gets (Google)"
                >
                  <input
                    type="checkbox"
                    checked={sunOn}
                    disabled={sunLoading}
                    onChange={(e) => void toggleSunlight(e.target.checked)}
                    aria-label="Sunlight per panel"
                    className="absolute inset-0 cursor-pointer appearance-none rounded-lg opacity-0"
                  />
                  <Sun className="size-5" strokeWidth={1.75} aria-hidden />
                  <span aria-hidden>
                    {sunLoading ? "Loading…" : "Sunlight"}
                  </span>
                </label>
              )}
              {props.photos.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPhotos((v) => !v)}
                  aria-pressed={showPhotos}
                  aria-label="Survey photos"
                  title="Survey photos"
                  className={railBtn(showPhotos)}
                >
                  <Images className="size-5" strokeWidth={1.75} aria-hidden />
                  <span aria-hidden>Photos</span>
                </button>
              )}
            </div>
          </div>

          {tool !== "select" && (
            <div
              className="absolute top-3 right-[92px] left-[88px] z-20 rounded-xl border bg-card/95 px-3 py-2 text-[13px] shadow-[0_4px_12px_rgba(16,24,40,0.12)]"
              aria-label="Tool options"
            >
              <div className="flex min-h-8 flex-wrap items-center gap-2">
                {tool === "strings" && (
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="radiogroup"
                    aria-label="String to wire"
                  >
                    {Array.from(
                      { length: Math.max(1, maxString) },
                      (_, i) => i + 1,
                    ).map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={activeString === n}
                        onClick={() => setActiveString(n)}
                        className={cn(
                          "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 font-semibold",
                          activeString === n
                            ? "border-2 bg-card"
                            : "border-input text-ink-2",
                        )}
                        style={
                          activeString === n
                            ? { borderColor: stringColour(n) }
                            : undefined
                        }
                      >
                        <span
                          aria-hidden
                          className="size-2.5 rounded-[2px]"
                          style={{ background: stringColour(n) }}
                        />
                        String {n}
                        <span className="font-normal text-ink-3">
                          ({wired.strings.find((s) => s.n === n)?.panels ?? 0})
                        </span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setActiveString(maxString + 1)}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-dashed border-input px-2.5 font-semibold text-ink-2"
                    >
                      <Plus className="size-3.5" aria-hidden /> New string
                    </button>
                  </div>
                )}
                {tool === "cable" && (
                  <>
                    <label
                      htmlFor="cable-kind"
                      className="font-semibold text-ink-2"
                    >
                      Cable type
                    </label>
                    <Select
                      id="cable-kind"
                      value={cableKind}
                      onChange={(e) =>
                        setCableKind(e.target.value as CableKind)
                      }
                      className="h-8 w-36 px-2 text-[13px]"
                    >
                      {CABLE_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {CABLE_LABELS[k]}
                        </option>
                      ))}
                    </Select>
                    {draft && (
                      <>
                        <button
                          type="button"
                          onClick={() => finishCable(draft)}
                          disabled={draft.length < 2}
                          className="inline-flex h-8 items-center rounded-md bg-primary px-3 font-semibold text-primary-foreground disabled:opacity-50"
                        >
                          Finish cable
                        </button>
                        <button
                          type="button"
                          onClick={() => setDraft(null)}
                          className="inline-flex h-8 items-center rounded-md border border-input px-3 font-semibold text-ink-2"
                        >
                          Cancel
                        </button>
                      </>
                    )}
                  </>
                )}
                {tool === "draw" && roofDraft && (
                  <>
                    <span className="font-semibold text-ink-2">
                      {roofDraft.length} corner
                      {roofDraft.length === 1 ? "" : "s"}
                    </span>
                    <button
                      type="button"
                      onClick={() => finishRoof(roofDraft)}
                      disabled={roofDraft.length < 3}
                      className="inline-flex h-8 items-center rounded-md bg-primary px-3 font-semibold text-primary-foreground disabled:opacity-50"
                    >
                      Finish roof
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRoofDraft((d) =>
                          d && d.length > 1 ? d.slice(0, -1) : null,
                        )
                      }
                      className="inline-flex h-8 items-center rounded-md border border-input px-3 font-semibold text-ink-2"
                    >
                      Undo corner
                    </button>
                    <button
                      type="button"
                      onClick={() => setRoofDraft(null)}
                      className="inline-flex h-8 items-center rounded-md border border-input px-3 font-semibold text-ink-2"
                    >
                      Cancel
                    </button>
                  </>
                )}
                {tool === "mark" && (
                  <>
                    <label
                      htmlFor="marker-kind"
                      className="font-semibold text-ink-2"
                    >
                      What to mark
                    </label>
                    <Select
                      id="marker-kind"
                      value={markerKind}
                      onChange={(e) =>
                        setMarkerKind(e.target.value as MarkerKind)
                      }
                      className="h-8 w-48 px-2 text-[13px]"
                    >
                      {MARKER_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {MARKER_LABELS[k]}
                        </option>
                      ))}
                    </Select>
                  </>
                )}
              </div>
              <p className="mt-1 text-ink-3">{hint[tool]}</p>
            </div>
          )}

          {seg && seg.obstructions.length > 0 && (
            <div className="pointer-events-none absolute bottom-3 left-[88px] z-10 flex max-w-[50%] flex-wrap gap-1.5">
              {seg.obstructions.map((o, i) => (
                <span
                  key={i}
                  className="rounded-md border border-warning-border bg-warning-tint px-2.5 py-1 text-[13px] font-semibold text-warning-text"
                >
                  {o.label}
                  {setback != null && ` · ${setback} m setback`}
                </span>
              ))}
            </div>
          )}

          {!useMap && !view3d && (
            <div className="absolute right-3 bottom-3 z-20 flex flex-col overflow-hidden rounded-xl border bg-card shadow-[0_4px_12px_rgba(16,24,40,0.12)]">
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z * 1.4))}
                className="flex size-11 items-center justify-center border-b hover:bg-muted"
              >
                <Plus className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => Math.max(0.5, z / 1.4))}
                className="flex size-11 items-center justify-center hover:bg-muted"
              >
                <Minus className="size-4" aria-hidden />
              </button>
            </div>
          )}
          {picked.length > 0 && (
            <div
              className="absolute bottom-4 left-1/2 z-20 flex max-w-[calc(100%-180px)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl bg-foreground px-4 py-2 text-sm font-semibold text-white"
              data-testid="selection-bar"
            >
              {picked.length} panel{picked.length === 1 ? "" : "s"} selected
              <span className="font-normal text-white/70 max-md:hidden">
                {selectedPanel
                  ? "Drag or use the arrow keys to move"
                  : "Delete removes them"}
              </span>
              {selectedPanel && (
                <button
                  type="button"
                  className="rounded-md bg-white/15 px-3 py-1.5"
                  onClick={() => {
                    const s = segments.find((x) => x.id === selectedPanel.seg)!;
                    const p = s.panels[selectedPanel.i]!;
                    const r = { ...p, w: p.h, h: p.w };
                    const others = s.panels.filter(
                      (_, j) => j !== selectedPanel.i,
                    );
                    if (
                      !rectFits(r, polygonOf(s), setback ?? 0) ||
                      [...others, ...s.obstructions].some(
                        (o) =>
                          r.x < o.x + o.w &&
                          r.x + r.w > o.x &&
                          r.y < o.y + o.h &&
                          r.y + r.h > o.y,
                      )
                    )
                      return flash("No room to rotate that panel.");
                    updateSeg(s.id, (x) => ({
                      ...x,
                      panels: x.panels.map((q, j) =>
                        j === selectedPanel.i ? r : q,
                      ),
                    }));
                  }}
                >
                  Rotate
                </button>
              )}
              <label className="inline-flex items-center gap-1.5">
                <span className="sr-only">Put selected panels on a string</span>
                <select
                  value=""
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v) stringPicked(v === "none" ? null : Number(v));
                  }}
                  className="h-8 rounded-md bg-white/15 px-2 text-sm font-semibold text-white [&>option]:text-foreground"
                >
                  <option value="">Put on string…</option>
                  {Array.from({ length: maxString }, (_, i) => i + 1).map(
                    (n) => (
                      <option key={n} value={n}>
                        String {n}
                      </option>
                    ),
                  )}
                  <option value={maxString + 1}>
                    New string ({maxString + 1})
                  </option>
                  <option value="none">No string</option>
                </select>
              </label>
              <button
                type="button"
                className="rounded-md bg-white/15 px-3 py-1.5"
                onClick={removePicked}
              >
                Remove
              </button>
              <button
                type="button"
                aria-label="Clear selection"
                className="rounded-md px-2 py-1.5 text-white/70 hover:text-white"
                onClick={() => setPicked([])}
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          )}
          {message && (
            <p
              role="status"
              className="absolute bottom-20 left-1/2 z-10 max-w-md -translate-x-1/2 rounded-lg bg-card px-4 py-2 text-center text-sm font-medium shadow-[0_4px_12px_rgba(16,24,40,0.12)]"
            >
              {message}
            </p>
          )}
        </div>

        {sunOn && sunGrid && (
          <div
            className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t bg-card px-4 py-2.5 text-[13px] text-ink-2"
            data-testid="sunlight-summary"
          >
            <span className="inline-flex items-center gap-2" aria-hidden>
              <span className="text-xs text-muted-foreground">Shade</span>
              <span
                className="h-2.5 w-24 rounded-full"
                style={{
                  background: `linear-gradient(90deg, ${sunColour(0.3)}, ${sunColour(0.6)}, ${sunColour(0.8)}, ${sunColour(1)})`,
                }}
              />
              <span className="text-xs text-muted-foreground">Best</span>
            </span>
            <span>
              {sunSummary
                ? `${sunSummary.count} panel${sunSummary.count === 1 ? "" : "s"} average ${Math.round(sunSummary.avgShare * 100)}% of the best spot${sunSummary.kwh !== null ? `, about ${sunSummary.kwh.toLocaleString("en-GB")} kWh a year before system losses` : ""}.`
                : "Place panels to see how much sun each one gets."}
              {sunSummary &&
                sunSummary.low > 0 &&
                ` ${sunSummary.low} get under 80%: try the orange areas.`}
            </span>
            <span className="text-xs text-muted-foreground">
              Google sunlight map
              {sunGrid.imageryDate
                ? ` (imagery ${new Date(sunGrid.imageryDate).toLocaleDateString("en-GB", { month: "long", year: "numeric" })})`
                : ""}
              : a guide for placing panels. The quote uses the MCS method.
            </span>
          </div>
        )}
        {props.googleError && (
          <p
            role="alert"
            className="border-t bg-red-50 px-4 py-2.5 text-[13px] text-red-900"
          >
            Google refused the lookup: {props.googleError}. Check that the
            server key has the Geocoding, Places (New), Solar and Maps Static
            APIs enabled, billing on, and no website restriction (Settings ›
            Design rules › Check Google connection).
          </p>
        )}
        {mapError && (
          <p className="border-t bg-warning-tint px-4 py-2.5 text-[13px] text-warning-text">
            The live Google map couldn&rsquo;t load ({mapError}), so the saved
            aerial image is shown. Check the browser key&rsquo;s website
            restrictions.
          </p>
        )}
        {roofStatus !== "ok" && roofStatus !== "drawn" && (
          <p className="border-t bg-info-tint px-4 py-2.5 text-[13px] text-info-text">
            {roofStatus === "not_configured"
              ? "Roof data loads automatically once a Google Maps key is set up. Until then, use Draw roof to add each roof face."
              : roofStatus === "no_coverage"
                ? "Google has no roof data for this address. Use Draw roof to add each roof face."
                : roofStatus === "no_position"
                  ? "We couldn't find this address on the map. Search for the postcode above, or use Draw roof."
                  : "Roof data couldn't be loaded just now. Use Draw roof, or reload to try again."}
          </p>
        )}
        {showPhotos && (
          <ul className="grid grid-cols-3 gap-2 border-t p-3 sm:grid-cols-6">
            {props.photos.map((p, i) => (
              <li key={i} className="overflow-hidden rounded-md border">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed URLs */}
                <a href={p.url} target="_blank" rel="noreferrer">
                  <img
                    src={p.url}
                    alt={p.label}
                    className="aspect-[4/3] w-full object-cover"
                  />
                </a>
                <span className="block truncate px-2 py-1 text-xs">
                  {p.label}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div
        className={cn(
          "flex flex-col gap-4",
          full && "h-[calc(100dvh-24px)] overflow-y-auto pr-1",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p
            className="flex items-center gap-1.5 text-[13px] text-ink-3"
            role="status"
            aria-live="polite"
          >
            {save.state === "saved" && (
              <Check className="size-4 text-success" aria-hidden />
            )}
            {savedLabel}
            {save.version && (
              <span className="text-muted-foreground">
                · version {save.version}
              </span>
            )}
          </p>
          {save.version && (
            <div className="flex gap-2">
              <a
                href={`/api/projects/${props.projectId}/design/plan`}
                aria-disabled={save.state === "saving"}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-[13px] font-semibold text-ink-2 hover:bg-surface-subtle",
                  save.state === "saving" && "pointer-events-none opacity-50",
                )}
              >
                <Download className="size-4" aria-hidden /> Download design
              </a>
              <a
                href={`/api/projects/${props.projectId}/design/sld`}
                aria-disabled={save.state === "saving"}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-[13px] font-semibold text-ink-2 hover:bg-surface-subtle",
                  save.state === "saving" && "pointer-events-none opacity-50",
                )}
              >
                <Download className="size-4" aria-hidden /> Download SLD
              </a>
            </div>
          )}
        </div>

        <section
          aria-labelledby="faces-heading"
          className="flex flex-col gap-2 rounded-lg border bg-card p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="faces-heading" className="text-[15px] font-bold">
              Roof faces
            </h2>
            <span className="text-[13px] text-ink-3">
              {segments.length} face{segments.length === 1 ? "" : "s"}
            </span>
          </div>
          {segments.length === 0 && (
            <p className="text-[13px] text-ink-3">
              No roof faces yet. Draw one on the photo: click each corner,
              gutter edge first.
            </p>
          )}
          <ul className="flex flex-col gap-1.5">
            {segments.map((s) => {
              const name = s.label.split(" · ")[0];
              const on = s.id === selectedSeg;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedSeg(s.id)}
                    aria-pressed={on}
                    aria-label={`${name} · ${facing(s.azimuth)} · ${Math.round(s.pitch)}° · ${s.used ? `${s.panels.length} panels` : "not used"}`}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left hover:bg-surface-subtle",
                      on && "border-2 border-primary bg-accent-tint/40",
                      !s.used && "opacity-60",
                    )}
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-ink-2">
                      <Triangle className="size-4" aria-hidden />
                    </span>
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="text-sm font-semibold">{name}</span>
                      <span className="flex flex-wrap gap-1 text-[12px] text-ink-2">
                        <span className="rounded bg-muted px-1.5 py-0.5">
                          {Math.round(s.pitch)}°
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5">
                          {facing(s.azimuth)}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5">
                          {Math.round(faceArea(s))} m²
                        </span>
                        <span className="rounded bg-accent-tint px-1.5 py-0.5 font-semibold text-accent-strong">
                          {s.used ? `${s.panels.length} panels` : "not used"}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={() => chooseTool("draw")}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-dashed border-input text-sm font-semibold text-ink-2 hover:bg-surface-subtle"
          >
            <Plus className="size-4" aria-hidden /> Add roof face
          </button>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {segments.length === 0 && googleSegments.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSegments(googleSegments);
                  setRoofSource("google_solar");
                  setSelectedSeg(googleSegments[0]!.id);
                  setPlanStrings(null);
                  flash(
                    `Added Google's ${googleSegments.length} roof outline${googleSegments.length === 1 ? "" : "s"}. Check each against the photo.`,
                  );
                }}
                className="font-semibold text-accent-strong hover:underline"
              >
                Use Google&rsquo;s roof outlines ({googleSegments.length})
              </button>
            )}
            {segments.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const panels = segments.reduce(
                    (n, x) => n + x.panels.length,
                    0,
                  );
                  if (
                    panels > 0 &&
                    !window.confirm(
                      `Remove all ${segments.length} roof faces and their ${panels} panels?`,
                    )
                  )
                    return;
                  setSegments([]);
                  setRoofSource("drawn");
                  setSelectedSeg(null);
                  setSelectedPanel(null);
                  setPlanStrings(null);
                  flash(
                    "All roof faces removed. Use Draw roof to add each face.",
                  );
                }}
                className="font-semibold text-red-700 hover:underline"
              >
                Remove all roof faces
              </button>
            )}
          </div>
        </section>

        {seg && (
          <section
            aria-labelledby="roof-card"
            className="flex flex-col gap-3 rounded-lg border bg-card p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="roof-card" className="text-[17px] font-bold">
                {seg.label.split(" · ")[0]}
              </h2>
              <label className="inline-flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={seg.used}
                  onChange={(e) =>
                    updateSeg(seg.id, (x) => ({ ...x, used: e.target.checked }))
                  }
                  className="size-4 accent-[var(--primary)]"
                />{" "}
                Use this roof
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  ["pitch", "Pitch (°)", 0, 70],
                  ["azimuth", "Facing (° from north)", 0, 360],
                  ["width", "Along ridge (m)", 1, 60],
                  ["depth", "Up the slope (m)", 1, 30],
                  ["insetLeft", "Hip inset left (m)", 0, 30],
                  ["insetRight", "Hip inset right (m)", 0, 30],
                  ["shadeFactor", "Shade factor (0–1)", 0.01, 1],
                ] as const
              )
                .filter(
                  ([key]) =>
                    !seg.outline ||
                    !["width", "depth", "insetLeft", "insetRight"].includes(
                      key,
                    ),
                )
                .map(([key, label, min, max]) => (
                  <label
                    key={key}
                    className="flex flex-col gap-1 text-[13px] font-semibold text-ink-2"
                  >
                    {label}
                    <input
                      type="number"
                      step={key === "shadeFactor" ? 0.01 : 0.1}
                      min={min}
                      max={max}
                      value={seg[key]}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isFinite(v) || v < min || v > max) return;
                        updateSeg(seg.id, (x) => {
                          // A drawn roof keeps its corners over the photo when its pitch or facing changes.
                          const next =
                            x.outline && (key === "pitch" || key === "azimuth")
                              ? reorientFace(
                                  x,
                                  key === "pitch" ? v : x.pitch,
                                  key === "azimuth" ? v : x.azimuth,
                                )
                              : { ...x, [key]: v };
                          if (
                            x.outline &&
                            (key === "pitch" || key === "azimuth")
                          )
                            next.panels = x.panels.filter((p) =>
                              rectFits(p, polygonOf(next), setback ?? 0),
                            );
                          if (key === "azimuth")
                            next.label = `${x.label.split(" · ")[0]} · ${facing(v)}`;
                          // Changing the roof's shape drops panels that no longer fit.
                          if (
                            [
                              "width",
                              "depth",
                              "insetLeft",
                              "insetRight",
                            ].includes(key)
                          )
                            next.panels = x.panels.filter((p) =>
                              rectFits(p, polygonOf(next), setback ?? 0),
                            );
                          return next;
                        });
                      }}
                      className="h-10 rounded-md border border-input bg-card px-3 text-sm font-normal text-foreground"
                    />
                  </label>
                ))}
              <label className="flex items-center gap-2 self-end pb-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={seg.landscape}
                  onChange={(e) =>
                    updateSeg(seg.id, (x) => ({
                      ...x,
                      landscape: e.target.checked,
                    }))
                  }
                  className="size-4 accent-[var(--primary)]"
                />{" "}
                Landscape panels
              </label>
            </div>
            <p className="text-[13px] text-muted-foreground">
              {Math.round(faceArea(seg) * 10) / 10} m² of roof
              {seg.outline
                ? " · drawn shape: drag its corners on the plan to adjust"
                : " · drag its corners on the plan to reshape it"}
            </p>
            {seg.suggestedPanels != null && (
              <p className="text-[13px] text-muted-foreground">
                Google suggests up to {seg.suggestedPanels} panels on this roof.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fill(seg)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                <Sparkles className="size-4" aria-hidden /> Fill panels
              </button>
              <button
                type="button"
                onClick={() => updateSeg(seg.id, (x) => ({ ...x, panels: [] }))}
                className="inline-flex h-9 items-center rounded-md border border-input px-3 text-[13px] font-semibold text-ink-2 hover:bg-surface-subtle"
              >
                Clear panels
              </button>
              {seg.obstructions.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    updateSeg(seg.id, (x) => ({ ...x, obstructions: [] }))
                  }
                  className="inline-flex h-9 items-center rounded-md border border-input px-3 text-[13px] font-semibold text-ink-2 hover:bg-surface-subtle"
                >
                  Clear obstructions
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm(`Delete ${seg.label.split(" · ")[0]}?`))
                    return;
                  setSegments((all) => all.filter((s) => s.id !== seg.id));
                  setSelectedSeg(null);
                }}
                className="inline-flex h-9 items-center rounded-md px-3 text-[13px] font-semibold text-red-700 hover:bg-red-50"
              >
                Delete roof
              </button>
            </div>
          </section>
        )}

        <section
          aria-labelledby="equipment"
          className="flex flex-col gap-3 rounded-lg border bg-card p-5"
        >
          <h2 id="equipment" className="text-[17px] font-bold">
            Equipment
          </h2>
          <EquipmentSelect
            id="eq-panel"
            label={`Panel × ${totalPanels}`}
            value={panelId ?? ""}
            onChange={(v) => setPanelId(v || null)}
            options={props.panels}
            empty="No panels yet: find one below"
          />
          {pickPanel || !props.panels.length ? (
            <PanelPicker
              onPicked={(id, note) => {
                setPanelId(id);
                setPickPanel(false);
                router.refresh();
                flash(
                  note ??
                    "Panel chosen. Press Fill panels, or use the Panels tool to place them.",
                );
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setPickPanel(true)}
              className="w-fit text-[13px] font-semibold text-primary hover:underline"
            >
              Find another panel in the library
            </button>
          )}
          <EquipmentSelect
            id="eq-inverter"
            label="Inverter"
            value={inverterChoice}
            onChange={setInverterChoice}
            options={props.inverters}
            auto={
              autoInverter
                ? `Auto-match: ${autoInverter.name}`
                : "Auto-match (no inverter fits yet)"
            }
            empty="Add inverters in Settings › Products"
            hint={result.dcAc ? `DC/AC ${result.dcAc}` : undefined}
          />
          <div className="flex gap-2.5">
            <div className="flex-1">
              <EquipmentSelect
                id="eq-battery"
                label="Battery"
                value={batteryId ?? ""}
                onChange={(v) => setBatteryId(v || null)}
                options={props.batteries}
                none="No battery"
                empty="Add batteries in Settings › Products"
              />
            </div>
            {batteryId && (
              <label className="flex w-20 flex-col gap-1.5 text-[13px] font-semibold text-ink-2">
                Qty
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={batteryCount}
                  onChange={(e) =>
                    setBatteryCount(
                      Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                    )
                  }
                  className="h-10 rounded-md border border-input px-3 text-sm font-normal"
                />
              </label>
            )}
          </div>
        </section>

        {totalPanels > 0 && (
          <StringsCard
            wired={wired.strings}
            auto={wired.strings.length ? null : result.strings}
            check={result.stringCheck}
            mpptCount={mpptCount}
            onMppt={(n, mppt) =>
              setPlanStrings({
                strings: (stringPlan?.strings ?? []).map((s, i) =>
                  i === n - 1 ? { mppt } : s,
                ),
              })
            }
            onAutoAssign={autoAssign}
            onClear={() => {
              setSegments((all) =>
                all.map((s) => ({
                  ...s,
                  panels: s.panels.map((p) => ({ ...p, s: null })),
                })),
              );
              setPlanStrings(null);
            }}
            onWireByHand={() => {
              chooseTool("strings");
              setActiveString(1);
            }}
          />
        )}

        <SitePlanCard
          markup={markup}
          selected={selectedItem}
          onSelect={setSelectedItem}
          onChange={updateMarkup}
        />

        <section
          aria-labelledby="results"
          className="flex flex-col gap-4 rounded-lg border bg-card p-5"
        >
          <div className="flex items-center justify-between">
            <h2 id="results" className="text-[17px] font-bold">
              Results
            </h2>
            <span className="text-[13px] font-semibold text-ink-3">
              MCS method
            </span>
          </div>
          <div className="rounded-[10px] bg-accent-tint p-4">
            <p className="text-sm font-medium text-accent-strong">
              Annual generation
            </p>
            <p className="stat text-[32px] leading-tight font-bold text-accent-strong">
              {result.annualKwh !== null
                ? `${result.annualKwh.toLocaleString("en-GB")} kWh`
                : "—"}
            </p>
            {props.saved?.pvgisKwh && result.annualKwh ? (
              <p className="text-[13px] font-medium text-accent-strong">
                PVGIS cross-check {props.saved.pvgisKwh.toLocaleString("en-GB")}{" "}
                kWh ({props.saved.pvgisKwh >= result.annualKwh ? "+" : ""}
                {(
                  ((props.saved.pvgisKwh - result.annualKwh) /
                    result.annualKwh) *
                  100
                ).toFixed(1)}
                %)
              </p>
            ) : (
              result.annualKwh === null && (
                <p className="text-[13px] text-accent-strong">
                  Needs your MCS tables (see below).
                </p>
              )
            )}
            {props.saved?.googleKwh && result.annualKwh ? (
              <p className="text-[13px] font-medium text-accent-strong">
                Google Solar estimate{" "}
                {props.saved.googleKwh.toLocaleString("en-GB")} kWh DC (
                {props.saved.googleKwh >= result.annualKwh ? "+" : ""}
                {(
                  ((props.saved.googleKwh - result.annualKwh) /
                    result.annualKwh) *
                  100
                ).toFixed(1)}
                %)
              </p>
            ) : null}
            {props.saved?.imageryDate && (
              <p className="text-xs text-accent-strong/80">
                Aerial imagery from{" "}
                {new Date(props.saved.imageryDate).toLocaleDateString("en-GB", {
                  month: "long",
                  year: "numeric",
                })}
              </p>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-4">
            <Figure
              label="System size"
              value={`${result.kWp.toFixed(2)} kWp`}
            />
            <Figure
              label="Self-use"
              value={
                result.selfUseWithBattery !== null
                  ? `${pct(result.selfUse)} → ${pct(result.selfUseWithBattery)}`
                  : pct(result.selfUse)
              }
              sub={
                result.selfUseWithBattery !== null ? "with battery" : undefined
              }
            />
            <Figure
              label="Yearly saving"
              value={
                result.yearlySavingPence !== null
                  ? formatPence(
                      Math.round(result.yearlySavingPence / 100) * 100,
                    )
                  : "—"
              }
            />
            {props.hasEv && (
              <Figure
                label="EV miles from solar"
                value={
                  result.evMiles !== null
                    ? result.evMiles.toLocaleString("en-GB")
                    : "—"
                }
              />
            )}
          </dl>
          <button
            type="button"
            onClick={() => setShowBreakdown((v) => !v)}
            aria-expanded={showBreakdown}
            className="self-start text-sm font-semibold text-primary hover:text-accent-strong"
          >
            {showBreakdown ? "Hide breakdown" : "See monthly breakdown →"}
          </button>
          {showBreakdown && (
            <div className="flex flex-col gap-3">
              {props.saved?.pvgisMonthly ? (
                <figure className="flex flex-col gap-1">
                  <div
                    className="flex h-24 items-end gap-1"
                    role="img"
                    aria-label={`Monthly generation (PVGIS): ${props.saved.pvgisMonthly.map((v, i) => `${MONTHS[i]} ${v} kWh`).join(", ")}`}
                  >
                    {props.saved.pvgisMonthly.map((v, i) => (
                      <span
                        key={i}
                        className="flex-1 rounded-t-sm bg-primary"
                        style={{
                          height: `${(v / Math.max(...props.saved!.pvgisMonthly!)) * 100}%`,
                        }}
                      />
                    ))}
                  </div>
                  <div
                    className="flex gap-1 text-center text-[11px] text-muted-foreground"
                    aria-hidden
                  >
                    {MONTHS.map((m, i) => (
                      <span key={i} className="flex-1">
                        {m}
                      </span>
                    ))}
                  </div>
                  <figcaption className="text-xs text-muted-foreground">
                    Monthly profile from PVGIS, kWh.
                  </figcaption>
                </figure>
              ) : (
                <p className="text-[13px] text-muted-foreground">
                  The monthly chart appears once PVGIS has run for this design.
                </p>
              )}
              <table className="w-full text-[13px]">
                <thead className="text-left text-ink-3">
                  <tr>
                    <th className="py-1 font-semibold">Roof</th>
                    <th className="py-1 text-right font-semibold">Panels</th>
                    <th className="py-1 text-right font-semibold">kWp</th>
                    <th className="py-1 text-right font-semibold">
                      Pitch / facing
                    </th>
                    <th className="py-1 text-right font-semibold">SF</th>
                    <th className="py-1 text-right font-semibold">kWh/yr</th>
                  </tr>
                </thead>
                <tbody>
                  {result.perArray.map((a) => (
                    <tr key={a.id} className="border-t border-divider">
                      <td className="py-1.5">{a.label.split(" · ")[0]}</td>
                      <td className="py-1.5 text-right">{a.panels}</td>
                      <td className="py-1.5 text-right">{a.kWp.toFixed(2)}</td>
                      <td className="py-1.5 text-right">
                        {Math.round(a.pitch)}° / {Math.round(a.azimuth)}°
                      </td>
                      <td className="py-1.5 text-right">{a.shadeFactor}</td>
                      <td className="py-1.5 text-right">
                        {a.annualKwh ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {g99 && result.connection && (
          <section
            className="flex gap-3 rounded-lg border border-warning-border bg-warning-tint p-5"
            aria-labelledby="g99"
          >
            <AlertTriangle
              className="size-5 shrink-0 text-warning"
              aria-hidden
            />
            <div>
              <h2 id="g99" className="font-bold text-warning-text">
                G99 application needed
              </h2>
              <p className="text-sm text-warning-text">
                Export capacity is {result.exportKw} kW, over{" "}
                {result.connection.thresholdKw} kW. Apply to the DNO before
                install; it joins the paperwork list when paperwork arrives.
              </p>
            </div>
          </section>
        )}

        {result.notes.length > 0 && (
          <section
            aria-labelledby="needs"
            className="flex flex-col gap-2 rounded-lg border border-info/30 bg-info-tint p-5"
          >
            <h2 id="needs" className="text-sm font-bold text-info-text">
              To finish the figures
            </h2>
            <ul className="list-disc pl-5 text-[13px] text-info-text">
              {result.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function Figure({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div>
      <dt className="text-sm text-ink-3">{label}</dt>
      <dd className="stat text-xl font-bold">{value}</dd>
      {sub && <dd className="text-xs text-muted-foreground">{sub}</dd>}
    </div>
  );
}

function EquipmentSelect({
  id,
  label,
  value,
  onChange,
  options,
  auto,
  none,
  empty,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: CatalogueOption[];
  auto?: string;
  none?: string;
  empty: string;
  hint?: string;
}) {
  const chosen = options.find((o) => o.id === value);
  const detail = chosen
    ? [
        chosen.best?.costPence != null
          ? `${formatPence(chosen.best.costPence)} each`
          : null,
        chosen.best
          ? chosen.best.inStock
            ? `in stock at ${chosen.best.supplierName}`
            : `from ${chosen.best.supplierName}`
          : "no supplier price",
        hint,
      ]
        .filter(Boolean)
        .join(" · ")
    : hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-ink-2">
        {label}
      </label>
      {options.length === 0 ? (
        <p className="rounded-md border border-dashed border-input px-3 py-2 text-[13px] text-muted-foreground">
          {empty}
        </p>
      ) : (
        <Select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-11"
        >
          {auto && <option value="auto">{auto}</option>}
          {none && <option value="">{none}</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
      )}
      {detail && (
        <span className="text-[13px] text-muted-foreground">{detail}</span>
      )}
    </div>
  );
}

/** A small text label with a white backing, drawn in plan metres. */
function PlanLabel({
  x,
  y,
  text,
  colour,
}: {
  x: number;
  y: number;
  text: string;
  colour: string;
}) {
  const w = text.length * 0.27 + 0.5;
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      <rect
        x={-w / 2}
        y={-0.42}
        width={w}
        height={0.8}
        rx={0.18}
        fill="#ffffff"
        opacity={0.92}
      />
      <text
        y={0.18}
        fontSize={0.5}
        fontWeight={600}
        textAnchor="middle"
        fill={colour}
      >
        {text}
      </text>
    </g>
  );
}
