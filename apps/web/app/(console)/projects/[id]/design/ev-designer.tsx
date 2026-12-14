"use client";

import { evaluateEvDesign, formatPence, parseAmps, type CableRow, type DesignSettings } from "@goinstall/core";
import { Check, ClipboardList, FileText, Info, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Select } from "@/components/ui/input";
import { createProposalAction } from "@/lib/actions/proposals";
import { saveEvDesignAction, type EvDesignPayload } from "@/lib/actions/ev-design";
import { cn, timeAgo } from "@/lib/utils";
import type { EvInitial } from "./ev-data";
import type { CatalogueOption } from "./solar-designer";

export interface KitOption {
  id: string;
  name: string;
  category: string;
  sellPence: number | null;
}

export interface EvDesignerProps {
  projectId: string;
  initial: EvInitial;
  chargers: CatalogueOption[];
  /** Everything else in the catalogue, for the kit list. */
  kitOptions: KitOption[];
  rules: { cables: CableRow[] | null; settings: DesignSettings };
  survey: {
    mainFuse: string | null;
    phases: 1 | 3;
    earthing: string | null;
    chargerLocation: string | null;
    cableRunM: number | null;
    tethered: string | null;
  };
  /** Survey answers to show beside the design, as question and answer. */
  answers: { label: string; value: string }[];
  surveyHref: string | null;
  photos: { url: string; label: string }[];
  solarDesigned: boolean;
  /** The project's proposal, if one has been made. */
  proposal: { id: string; status: string } | null;
}

const EARTHING = ["TN-C-S (PME)", "TN-S", "TT"];
const CATEGORY_LABELS: Record<string, string> = {
  cable: "Cable",
  electrical: "Electrical",
  mounting: "Mounting",
  labour: "Labour",
  other: "Other",
  panel: "Panels",
  inverter: "Inverters",
  battery: "Batteries",
};

/**
 * The EV design, filled in from the survey with no map: the charger, the
 * supply and cable checks, and the kit list that goes on the proposal.
 */
export function EvDesigner(props: EvDesignerProps) {
  const router = useRouter();
  const methods = useMemo(() => [...new Set(props.rules.cables?.map((c) => c.method) ?? [])], [props.rules.cables]);
  const init = props.initial;
  const [d, setD] = useState<EvDesignPayload>(() => ({
    ...init,
    // No map: the cable length is always entered (from the survey to start).
    background: "plain",
    routeLengthMeasured: false,
    chargerProductId: init.chargerProductId ?? props.chargers[0]?.id ?? null,
    mainFuseA: init.mainFuseA ?? parseAmps(props.survey.mainFuse),
    phases: init.version ? init.phases : props.survey.phases,
    earthing: init.earthing ?? (props.survey.earthing && props.survey.earthing !== "Not sure" ? props.survey.earthing : null),
    tethered: init.tethered ?? (props.survey.tethered ? /tethered/i.test(props.survey.tethered) : null),
    routeLengthM: init.routeLengthM ?? props.survey.cableRunM,
    routeMethods: init.routeMethods.length ? init.routeMethods.slice(0, 1) : [],
    chargerLabel: init.version ? init.chargerLabel : props.survey.chargerLocation ? `Charger · ${props.survey.chargerLocation}` : "Charger",
    kit: init.kit ?? [],
  }));
  const [photoIndex, setPhotoIndex] = useState<number | null>(null);
  const [save, setSave] = useState<{ state: "idle" | "saving" | "saved" | "error"; at: string | null; version: number | null; error?: string }>({
    state: init.version ? "saved" : "idle",
    at: init.savedAt,
    version: init.version,
  });
  const first = useRef(true);
  const set = <K extends keyof EvDesignPayload>(k: K, v: EvDesignPayload[K]) => setD((x) => ({ ...x, [k]: v }));
  const charger = props.chargers.find((c) => c.id === d.chargerProductId) ?? null;
  const result = useMemo(
    () =>
      evaluateEvDesign({
        route: [],
        routeMethods: d.routeMethods,
        routeLengthM: d.routeLengthM,
        routeLengthMeasured: false,
        charger: charger ? (charger.specs as { rated_a?: number; rated_kw?: number; phases?: number }) : null,
        mainFuseA: d.mainFuseA,
        existingDemandA: d.existingDemandA,
        rules: {
          cables: props.rules.cables,
          voltDropLimitPct: props.rules.settings.evVoltDropLimitPct ?? null,
          chargerDiversity: props.rules.settings.evChargerDiversity ?? null,
        },
      }),
    [d, charger, props.rules],
  );

  const saveNow = async (payload: EvDesignPayload) => {
    const r = await saveEvDesignAction(props.projectId, { ...payload, background: "plain", routeLengthMeasured: false });
    if (r.error) setSave((s) => ({ ...s, state: "error", error: r.error }));
    else setSave({ state: "saved", at: r.savedAt ?? null, version: r.version ?? null });
    return r;
  };
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setSave((s) => ({ ...s, state: "saving" }));
    const t = setTimeout(async () => {
      const r = await saveNow(d);
      if (!r.error) router.refresh();
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);

  // Create the proposal from what's on screen: save first so nothing typed is lost.
  const [building, startBuild] = useTransition();
  const [buildError, setBuildError] = useState<string | null>(null);
  const createProposal = () =>
    startBuild(async () => {
      setBuildError(null);
      const saved = await saveNow(d);
      if (saved.error) return setBuildError(saved.error);
      const r = await createProposalAction(props.projectId);
      if (r.error) return setBuildError(r.error);
      router.push(`/projects/${props.projectId}/proposal?v=${r.proposalId}`);
    });

  const kitById = new Map(props.kitOptions.map((k) => [k.id, k]));
  const kitTotal = d.kit.reduce((n, k) => n + (kitById.get(k.productId)?.sellPence ?? 0) * k.quantity, 0);
  const kitGroups = Object.entries(
    props.kitOptions.reduce<Record<string, KitOption[]>>((g, k) => ((g[k.category] ??= []).push(k), g), {}),
  ).sort(([a], [b]) => (CATEGORY_LABELS[a] ?? a).localeCompare(CATEGORY_LABELS[b] ?? b));
  const [adding, setAdding] = useState("");
  const addKit = (id: string) => {
    if (!id) return;
    setD((x) => {
      const has = x.kit.find((k) => k.productId === id);
      const quantity = kitById.get(id)?.category === "cable" && x.routeLengthM ? Math.ceil(x.routeLengthM) : 1;
      return { ...x, kit: has ? x.kit.map((k) => (k.productId === id ? { ...k, quantity: k.quantity + 1 } : k)) : [...x.kit, { productId: id, quantity }] };
    });
    setAdding("");
  };
  const setKitQty = (id: string, quantity: number) => setD((x) => ({ ...x, kit: x.kit.map((k) => (k.productId === id ? { ...k, quantity } : k)) }));
  const removeKit = (id: string) => setD((x) => ({ ...x, kit: x.kit.filter((k) => k.productId !== id) }));

  const photo = photoIndex === null ? null : (props.photos[photoIndex] ?? null);
  const vdOk = result.voltDropPct !== null && result.voltDropLimitPct !== null && result.voltDropPct <= result.voltDropLimitPct;
  const savedLabel =
    save.state === "saving" ? "Saving…" : save.state === "error" ? `Not saved: ${save.error}` : save.at ? `Saved ${timeAgo(save.at)}` : "Not saved yet";

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[1fr_380px]">
      <div className="flex min-w-0 flex-col gap-5">
        <section aria-labelledby="ev-survey" className="flex flex-col gap-4 rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="ev-survey" className="flex items-center gap-2 text-[17px] font-bold">
              <ClipboardList className="size-5 text-ink-3" aria-hidden /> From the survey
            </h2>
            {props.surveyHref && (
              <Link href={props.surveyHref} className="text-sm font-semibold text-primary hover:underline">
                Open survey
              </Link>
            )}
          </div>
          {props.answers.length ? (
            <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
              {props.answers.map((a) => (
                <div key={a.label} className="flex flex-col">
                  <dt className="text-[13px] text-ink-3">{a.label}</dt>
                  <dd className="text-sm font-semibold">{a.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-ink-3">No survey answers yet. Fill in the design by hand, or send the customer the EV survey.</p>
          )}
          {props.photos.length > 0 && (
            <div>
              <p className="mb-2 text-[13px] font-semibold text-ink-2">Photos</p>
              <ul className="flex flex-wrap gap-2">
                {props.photos.map((p, i) => (
                  <li key={p.url}>
                    <button
                      type="button"
                      onClick={() => setPhotoIndex(i === photoIndex ? null : i)}
                      aria-pressed={i === photoIndex}
                      aria-label={`Photo: ${p.label}`}
                      className={cn("block overflow-hidden rounded-md border-2 border-transparent", i === photoIndex && "border-primary")}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt="" className="size-20 object-cover" />
                    </button>
                  </li>
                ))}
              </ul>
              {photo && (
                <figure className="mt-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.url} alt={photo.label} className="max-h-[420px] w-full rounded-md bg-muted object-contain" />
                  <figcaption className="mt-1 text-[13px] capitalize text-ink-3">{photo.label}</figcaption>
                </figure>
              )}
            </div>
          )}
        </section>

        <section aria-labelledby="ev-kit" className="flex flex-col gap-3 rounded-lg border bg-card p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="ev-kit" className="text-[17px] font-bold">
              Kit
            </h2>
            {d.kit.length > 0 && <span className="text-sm text-ink-3">{formatPence(kitTotal)} before VAT</span>}
          </div>
          <p className="text-[13px] text-ink-3">Cable, isolator, post, labour and anything else for this install. Each item is a line on the proposal beside the charger.</p>
          {d.kit.length > 0 && (
            <ul className="flex flex-col divide-y rounded-md border" aria-label="Kit list">
              {d.kit.map((k) => {
                const p = kitById.get(k.productId);
                return (
                  <li key={k.productId} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{p?.name ?? "No longer in the catalogue"}</span>
                      <span className="text-[13px] text-ink-3">
                        {[p ? (CATEGORY_LABELS[p.category] ?? p.category) : null, p?.sellPence != null ? `${formatPence(p.sellPence)} each` : "No sell price"].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <label className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">
                      Qty
                      <input
                        type="number"
                        min={0.1}
                        step="any"
                        value={k.quantity}
                        aria-label={`Quantity of ${p?.name ?? "item"}`}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v > 0) setKitQty(k.productId, v);
                        }}
                        className="h-9 w-20 rounded-md border border-input px-2 text-sm font-normal"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => removeKit(k.productId)}
                      aria-label={`Remove ${p?.name ?? "item"}`}
                      className="inline-flex size-9 items-center justify-center rounded-md text-ink-3 hover:bg-muted hover:text-red-700"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {props.kitOptions.length ? (
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-2">
              Add an item
              <span className="flex gap-2">
                <Select value={adding} onChange={(e) => addKit(e.target.value)} className="h-10 flex-1">
                  <option value="">Choose from the catalogue…</option>
                  {kitGroups.map(([cat, items]) => (
                    <optgroup key={cat} label={CATEGORY_LABELS[cat] ?? cat}>
                      {items.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name}
                          {k.sellPence != null ? ` · ${formatPence(k.sellPence)}` : ""}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
              </span>
            </label>
          ) : (
            <p className="rounded-md border border-dashed border-input px-3 py-2 text-[13px] text-muted-foreground">Add cable, isolators and labour in Settings › Products to pick them here.</p>
          )}
        </section>

        <section aria-labelledby="ev-proposal" className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-5">
          <div>
            <h2 id="ev-proposal" className="flex items-center gap-2 text-[17px] font-bold">
              <FileText className="size-5 text-ink-3" aria-hidden /> Proposal
            </h2>
            <p className="text-[13px] text-ink-3">
              {props.proposal
                ? "Rebuild the draft from this design, or open it to edit and send."
                : "The charger and kit become the quote. You can edit the lines before sending."}
            </p>
            {buildError && (
              <p role="alert" className="mt-1 text-[13px] font-semibold text-red-700">
                {buildError}
              </p>
            )}
          </div>
          <div className="flex gap-2">
            {props.proposal && (
              <Link href={`/projects/${props.projectId}/proposal`} className="inline-flex h-10 items-center rounded-md border px-4 text-sm font-semibold hover:bg-muted">
                Open proposal
              </Link>
            )}
            <button
              type="button"
              onClick={createProposal}
              disabled={building || !d.chargerProductId}
              className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-semibold text-white disabled:opacity-60"
            >
              {building ? "Building…" : props.proposal && props.proposal.status === "draft" ? "Update proposal" : "Create proposal"}
            </button>
          </div>
        </section>
      </div>

      <div className="flex flex-col gap-5">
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

        <section
          aria-labelledby="ev-charger"
          className="flex flex-col gap-3 rounded-lg border bg-card p-5"
        >
          <h2 id="ev-charger" className="text-[17px] font-bold">
            Charger
          </h2>
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="ev-model"
              className="text-[13px] font-semibold text-ink-2"
            >
              Model
            </label>
            {props.chargers.length ? (
              <Select
                id="ev-model"
                value={d.chargerProductId ?? ""}
                onChange={(e) =>
                  set("chargerProductId", e.target.value || null)
                }
                className="h-11"
              >
                {props.chargers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            ) : (
              <p className="rounded-md border border-dashed border-input px-3 py-2 text-[13px] text-muted-foreground">
                Add chargers in Settings › Products
              </p>
            )}
            {charger && (
              <span className="text-[13px] text-muted-foreground">
                {[
                  charger.best?.costPence != null
                    ? formatPence(charger.best.costPence)
                    : null,
                  charger.best
                    ? charger.best.inStock
                      ? `in stock at ${charger.best.supplierName}`
                      : `from ${charger.best.supplierName}`
                    : null,
                  result.chargerA ? `${result.chargerA} A` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
          </div>
          <Segmented
            label="Mounting"
            value={d.mounting}
            options={[
              ["wall", "Wall"],
              ["post", "Post"],
            ]}
            onChange={(v) => set("mounting", v as "wall" | "post")}
          />
          <Segmented
            label="Cable"
            value={
              d.tethered === null ? "" : d.tethered ? "tethered" : "socket"
            }
            options={[
              ["tethered", "Tethered"],
              ["socket", "Socket"],
            ]}
            onChange={(v) => set("tethered", v === "tethered")}
          />
        </section>

        <section
          aria-labelledby="ev-supply"
          className="flex flex-col gap-3 rounded-lg border bg-card p-5"
        >
          <h2 id="ev-supply" className="text-[17px] font-bold">
            Supply and load
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            <NumberField
              label="Main fuse (A)"
              value={d.mainFuseA}
              onChange={(v) =>
                set("mainFuseA", v === null ? null : Math.round(v))
              }
            />
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-2">
              Phases
              <Select
                value={d.phases}
                onChange={(e) => set("phases", Number(e.target.value) as 1 | 3)}
                className="h-10"
              >
                <option value={1}>Single phase</option>
                <option value={3}>Three phase</option>
              </Select>
            </label>
            <NumberField
              label="Existing max demand (A)"
              value={d.existingDemandA}
              onChange={(v) => set("existingDemandA", v)}
              hint="Assessed by your method"
            />
          </div>
          <Row
            label="Max demand with charger"
            value={
              result.demandA !== null
                ? `${result.demandA} A · ${result.loadManagementNeeded ? "over the fuse" : "OK"}`
                : "—"
            }
            tone={
              result.demandA === null
                ? undefined
                : result.loadManagementNeeded
                  ? "warn"
                  : "ok"
            }
          />
          <Row
            label="Load management"
            value={
              result.loadManagementNeeded === null
                ? "—"
                : result.loadManagementNeeded
                  ? "Needed"
                  : "Not needed"
            }
          />
          {result.fuseUpgradeWarning && (
            <p className="text-[13px] font-semibold text-warning-text">
              The main fuse may need upgrading: ask the DNO.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-2">
              Earthing
              <Select
                value={d.earthing ?? ""}
                onChange={(e) => set("earthing", e.target.value || null)}
                className="h-10"
              >
                <option value="">Not known yet</option>
                {EARTHING.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-2">
              Protection method
              <input
                value={d.protection ?? ""}
                onChange={(e) => set("protection", e.target.value || null)}
                placeholder="e.g. charger PEN protection"
                className="h-10 rounded-md border border-input px-3 text-sm font-normal"
              />
            </label>
          </div>
        </section>

        <section
          aria-labelledby="ev-cable"
          className="flex flex-col gap-3 rounded-lg border bg-card p-5"
        >
          <h2 id="ev-cable" className="text-[17px] font-bold">
            Cable
          </h2>
          <NumberField
            label="Cable needed (m)"
            value={d.routeLengthM}
            onChange={(v) => set("routeLengthM", v)}
            hint={props.survey.cableRunM !== null && d.routeLengthM === props.survey.cableRunM ? "From the survey. Include any rises, drops and the ends." : "Include the route, any rises and drops, and the ends."}
          />
          {(d.routeMethods.length
            ? d.routeMethods
            : [d.routeMethods[0] ?? ""]
          ).map((m, i) => (
            <label
              key={i}
              className="flex flex-col gap-1 text-[13px] font-semibold text-ink-2"
            >
              {d.routeMethods.length > 1
                ? `Part ${i + 1} installed`
                : "Installed"}
              {methods.length ? (
                <Select
                  value={m}
                  onChange={(e) =>
                    setD((x) => {
                      const next = [
                        ...(x.routeMethods.length ? x.routeMethods : [""]),
                      ];
                      next[i] = e.target.value;
                      return { ...x, routeMethods: next };
                    })
                  }
                  className="h-10"
                >
                  <option value="" disabled>
                    Choose…
                  </option>
                  {methods.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </Select>
              ) : (
                <span className="text-[13px] font-normal text-muted-foreground">
                  Upload your cable table to choose methods.
                </span>
              )}
            </label>
          ))}
          <Row
            label="Cable size"
            value={
              result.cableSizeMm2 !== null
                ? `${result.cableSizeMm2} mm² · auto`
                : "—"
            }
          />
          <Row
            label="Volt drop"
            value={
              result.voltDropPct !== null
                ? `${result.voltDropPct}% · ${vdOk ? "within limit" : "over limit"}`
                : "—"
            }
            tone={
              result.voltDropPct === null ? undefined : vdOk ? "ok" : "warn"
            }
          />
        </section>

        {props.solarDesigned && (
          <section className="flex items-center justify-between gap-4 rounded-lg border bg-card p-5">
            <div>
              <h2 className="font-bold">Charge from surplus solar</h2>
              <p className="text-[13px] text-ink-3">
                Uses the solar design for this project.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={d.solarDivert}
              aria-label="Charge from surplus solar"
              onClick={() => set("solarDivert", !d.solarDivert)}
              className={cn(
                "relative h-7 w-12 rounded-full transition-colors",
                d.solarDivert ? "bg-primary" : "bg-input",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 size-6 rounded-full bg-white transition-transform",
                  d.solarDivert && "translate-x-5",
                )}
              />
            </button>
          </section>
        )}

        <section className="flex gap-3 rounded-lg border border-info/30 bg-info-tint p-5">
          <Info className="size-5 shrink-0 text-info-text" aria-hidden />
          <div>
            <h2 className="font-bold text-info-text">
              DNO notification needed
            </h2>
            <p className="text-sm text-info-text">
              Every charger install is notified to the DNO. It joins the
              paperwork list, pre-filled from this design, when paperwork
              arrives.
            </p>
          </div>
        </section>

        {result.notes.length > 0 && (
          <section
            aria-labelledby="ev-needs"
            className="flex flex-col gap-2 rounded-lg border border-info/30 bg-info-tint p-5"
          >
            <h2 id="ev-needs" className="text-sm font-bold text-info-text">
              To finish the checks
            </h2>
            <ul className="list-disc pl-5 text-[13px] text-info-text">
              {result.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
              {props.rules.settings.evVoltDropLimitPct == null && (
                <li>Set the EV volt drop limit in Settings › Design rules.</li>
              )}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "ok" | "warn";
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-divider py-2 text-sm last:border-0">
      <span className="text-ink-3">{label}</span>
      <span
        className={cn(
          "text-right font-semibold",
          tone === "ok" && "text-success-text",
          tone === "warn" && "text-warning-text",
        )}
      >
        {tone === "ok" && <Check className="mr-1 inline size-4" aria-hidden />}
        {value}
      </span>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  hint?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-2">
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={0}
        value={value ?? ""}
        onChange={(e) =>
          onChange(
            e.target.value === "" ? null : Math.max(0, Number(e.target.value)),
          )
        }
        className="h-10 rounded-md border border-input px-3 text-sm font-normal text-foreground"
      />
      {hint && (
        <span className="text-xs font-normal text-muted-foreground">
          {hint}
        </span>
      )}
    </label>
  );
}

function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span
        className="text-[13px] font-semibold text-ink-2"
        id={`seg-${label}`}
      >
        {label}
      </span>
      <div
        role="group"
        aria-labelledby={`seg-${label}`}
        className="flex rounded-[9px] bg-divider p-[3px]"
      >
        {options.map(([v, l]) => (
          <button
            key={v}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={cn(
              "h-9 flex-1 rounded-[7px] text-sm font-semibold text-ink-3",
              value === v &&
                "bg-card text-foreground shadow-[0_1px_2px_rgba(16,24,40,0.1)]",
            )}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}
