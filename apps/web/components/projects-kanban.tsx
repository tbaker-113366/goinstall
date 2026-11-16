"use client";

import { PROJECT_STAGES, stageLabel, validateStageChange, type ProjectStage } from "@goinstall/core";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { Avatar, ProductTags, projectStageDotClass } from "@/components/domain";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { changeProjectStageAction } from "@/lib/actions/crm";
import type { ProjectRow } from "@/lib/queries";
import { addressLine, cn, formatMoney, timeAgo } from "@/lib/utils";

const COLUMNS: ProjectStage[] = [...PROJECT_STAGES, "lost"];

function compactMoney(total: number) {
  if (!total) return "";
  return total >= 1000 ? `£${Math.round(total / 1000)}k` : formatMoney(total);
}

/**
 * Projects by stage. Drag a card to another column, or use its "Move to"
 * list (the keyboard alternative). Moving forward asks first, because those
 * stages are normally set by what happens (proposal sent, deposit paid…);
 * Lost needs a reason and isn't allowed once the deposit is paid.
 */
export function ProjectsKanban({ projects }: { projects: ProjectRow[] }) {
  const [overrides, setOverrides] = useState<Record<string, ProjectStage>>({});
  useEffect(() => {
    setOverrides((o) => {
      const stale = Object.entries(o).filter(([id, stage]) => projects.find((p) => p.id === id)?.stage !== stage);
      return stale.length === Object.keys(o).length ? o : Object.fromEntries(stale);
    });
  }, [projects]);
  const shown = projects.map((p) => (overrides[p.id] ? { ...p, stage: overrides[p.id]! } : p));
  const [saving, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<ProjectStage | null>(null);
  const [lostFor, setLostFor] = useState<ProjectRow | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const name = (p: ProjectRow) => addressLine(p.site_address_line1, p.site_town) || p.contact_name;

  function move(p: ProjectRow, stage: ProjectStage, reason?: string) {
    if (stage === p.stage) return;
    if (stage === "lost" && !reason) {
      const check = validateStageChange(p.stage, "lost", { lostReason: "x" });
      if (!check.ok) return setError(`${name(p)}: ${check.error}`);
      setLostFor(p);
      dialogRef.current?.showModal();
      return;
    }
    const check = validateStageChange(p.stage, stage, { lostReason: reason });
    if (!check.ok) return setError(`${name(p)}: ${check.error}`);
    if (check.warning && !window.confirm(`Move ${name(p)} to ${stageLabel(stage)}?\n\n${check.warning}`)) return;
    setError(null);
    const previous = p.stage;
    setOverrides((o) => ({ ...o, [p.id]: stage }));
    startTransition(async () => {
      const r = await changeProjectStageAction(p.id, stage, reason);
      if (r.error) {
        setError(`${name(p)}: ${r.error}`);
        setOverrides((o) => ({ ...o, [p.id]: previous }));
      }
    });
  }

  return (
    <>
      {error && (
        <p role="alert" className="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}
      <div className="flex items-start gap-3.5 overflow-x-auto pb-2" data-testid="projects-board" aria-busy={saving}>
        {COLUMNS.map((stage) => {
          const cards = shown.filter((p) => p.stage === stage);
          const total = stage === "lost" ? 0 : cards.reduce((n, p) => n + Number(p.value ?? 0), 0);
          return (
            <section
              key={stage}
              aria-labelledby={`pcol-${stage}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(stage);
              }}
              onDragLeave={() => setDragOver((s) => (s === stage ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                const p = shown.find((x) => x.id === e.dataTransfer.getData("text/project-id"));
                if (p) move(p, stage);
              }}
              className={cn(
                "flex min-h-40 w-[264px] shrink-0 flex-col gap-2.5 rounded-lg p-3 transition-colors",
                stage === "lost" ? "bg-muted" : "bg-divider",
                dragOver === stage && "bg-accent-tint ring-2 ring-primary",
              )}
            >
              <div className="flex items-center justify-between px-1 pt-0.5 pb-1.5">
                <h2 id={`pcol-${stage}`} className={cn("flex items-center gap-2 text-sm font-bold", stage === "lost" && "text-ink-3")}>
                  <span className={cn("size-2 rounded-full", projectStageDotClass(stage))} aria-hidden />
                  {stageLabel(stage)}
                  <span className="rounded-full bg-card px-2 py-px text-xs font-bold text-ink-3 tabular-nums">{cards.length}</span>
                </h2>
                {total > 0 && <span className="text-[12.5px] font-medium text-ink-3 tabular-nums">{compactMoney(total)}</span>}
              </div>
              <ul className="grid gap-2.5">
                {cards.map((p) => (
                  <li
                    key={p.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/project-id", p.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    className={cn(
                      "flex cursor-grab flex-col gap-2 rounded-[10px] border bg-card p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition-colors hover:border-primary active:cursor-grabbing",
                      stage === "lost" && "bg-[#fcfcfd]",
                    )}
                    data-testid="project-card"
                  >
                    <div>
                      <Link href={`/projects/${p.id}`} className={cn("text-sm font-semibold hover:text-primary", stage === "lost" && "text-ink-3")}>
                        {addressLine(p.site_address_line1, p.site_town) || "No site address"}
                      </Link>
                      <p className="text-[13px] text-ink-3">{p.contact_name}</p>
                    </div>
                    {stage !== "lost" && <ProductTags products={p.products} />}
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[12.5px] text-muted-foreground">{[p.value ? formatMoney(p.value) : null, `moved ${timeAgo(p.stage_changed_at)}`].filter(Boolean).join(" · ")}</p>
                      {p.owner_name && <Avatar name={p.owner_name} />}
                    </div>
                    <label className="flex items-center gap-2 border-t border-divider pt-2 text-xs text-muted-foreground">
                      <span className="sr-only">Move {name(p)} to</span>
                      <span aria-hidden>Move to</span>
                      <select value={p.stage} onChange={(e) => move(p, e.target.value as ProjectStage)} className="h-7 flex-1 rounded-md border border-input bg-card px-1 text-xs text-foreground">
                        {COLUMNS.map((s) => (
                          <option key={s} value={s}>
                            {stageLabel(s)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <dialog ref={dialogRef} aria-labelledby="plost-title" className="m-auto w-full max-w-md rounded-lg border bg-card p-6 shadow-lg backdrop:bg-black/40" onClose={() => setLostFor(null)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const reason = String(new FormData(e.currentTarget).get("reason") ?? "").trim();
            if (!reason || !lostFor) return;
            move(lostFor, "lost", reason);
            dialogRef.current?.close();
          }}
          className="grid gap-4"
        >
          <h2 id="plost-title" className="text-base font-semibold">
            Mark {lostFor ? name(lostFor) : ""} as lost
          </h2>
          <Field label="Reason" htmlFor="plost-reason">
            <Input id="plost-reason" name="reason" required autoFocus placeholder="e.g. Went with another installer" key={lostFor?.id} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => dialogRef.current?.close()}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive">
              Mark lost
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
