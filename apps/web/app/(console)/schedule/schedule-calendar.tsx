"use client";

import { engineerGrid, type CalendarView } from "@goinstall/core";
import { AlertTriangle, ChevronLeft, ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ActionForm, FormMessage, SubmitButton, type FormState } from "@/components/forms";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { dragBookingToEngineerAction, notifyBookingCustomerAction, rescheduleBookingAction, saveBookingPeopleAction } from "@/lib/actions/bookings";
import { cn } from "@/lib/utils";

export interface Person {
  id: string;
  full_name: string;
  role: string;
  team_id: string | null;
}

export interface CalendarEvent {
  id: string;
  type: "survey" | "install" | "scaffold_up" | "scaffold_down" | "task";
  title: string;
  customer: string | null;
  address: string | null;
  projectId: string | null;
  /** Each UK date the booking covers. */
  dates: string[];
  allDay: boolean;
  time: string | null;
  startTime: string | null;
  people: { role: string; name: string }[];
  teamId: string | null;
  assignments: { role: string; teamId: string | null; userId: string | null }[];
  /** Who's on it, by role, for the People form. */
  assigned: {
    teamId: string | null;
    electricianId: string | null;
    surveyorId: string | null;
    scaffolderId: string | null;
    engineerIds: string[];
  };
  status: string;
  notifiedAt: string | null;
  confirmedAt: string | null;
  clash: boolean;
  notes: string | null;
  responses: { name: string; response: "accepted" | "declined"; reason: string | null }[];
}

const TONES: Record<CalendarEvent["type"], string> = {
  install: "border-l-primary bg-accent-tint text-accent-deep",
  survey: "border-l-info bg-info-tint text-info-text",
  scaffold_up: "border-l-warning bg-warning-tint text-warning-text",
  scaffold_down: "border-l-warning bg-warning-tint text-warning-text",
  task: "border-l-ink-3 bg-muted text-foreground",
};
const LEGEND: [CalendarEvent["type"], string][] = [
  ["install", "Installation"],
  ["survey", "Survey"],
  ["scaffold_up", "Scaffold"],
  ["task", "Task"],
];
const ROLE_LABELS: Record<string, string> = { team: "Team", electrician: "Electrician", scaffolder: "Scaffolder", surveyor: "Surveyor", engineer: "Engineer" };
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const day = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
const byTime = (a: CalendarEvent, b: CalendarEvent) => (a.allDay === b.allDay ? (a.startTime ?? "").localeCompare(b.startTime ?? "") : a.allDay ? -1 : 1);

/**
 * The Schedule calendar: day, week or month, filtered by team. Clicking a
 * booking opens its details, with Reschedule and Notify customer.
 */
export function ScheduleCalendar({
  view,
  date,
  today,
  range,
  events,
  teams,
  team,
  engineers,
  users,
  engineer,
  byEngineer,
}: {
  view: CalendarView;
  date: string;
  today: string;
  range: { from: string; to: string; days: string[]; prev: string; next: string };
  events: CalendarEvent[];
  teams: { id: string; name: string }[];
  team: string | null;
  engineers: { id: string; name: string; teamId: string | null }[];
  users: Person[];
  engineer: string | null;
  byEngineer: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [openId, setOpenId] = useState<string | null>(null);
  // Keep showing the open booking while the calendar follows it to new dates.
  const last = useRef<CalendarEvent | null>(null);
  const found = events.find((e) => e.id === openId) ?? null;
  if (found) last.current = found;
  const open = openId ? (found ?? last.current) : null;

  const href = (o: { view?: CalendarView; date?: string; team?: string | null; engineer?: string | null; by?: "engineer" | null }) => {
    const p = new URLSearchParams(params.toString());
    p.delete("week");
    p.set("view", o.view ?? view);
    p.set("date", o.date ?? date);
    const t = o.team === undefined ? team : o.team;
    if (t) p.set("team", t);
    else p.delete("team");
    const en = o.engineer === undefined ? engineer : o.engineer;
    if (en) p.set("engineer", en);
    else p.delete("engineer");
    const by = o.by === undefined ? (byEngineer ? "engineer" : null) : o.by;
    if (by) p.set("by", by);
    else p.delete("by");
    return `${pathname}?${p}`;
  };
  const engineerLayout = byEngineer && view !== "month";
  const on = (d: string) => events.filter((e) => e.dates.includes(d)).sort(byTime);
  const heading =
    view === "day" ? day(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : view === "week" ? `Week of ${day(range.from, { day: "numeric", month: "long", year: "numeric" })}` : day(date, { month: "long", year: "numeric" });
  const clashes = events.filter((e) => e.clash).length;

  return (
    <section aria-labelledby="calendar-heading" className="flex flex-col overflow-hidden rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <nav aria-label="Dates" className="flex items-center gap-1.5">
          <Link href={href({ date: range.prev })} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label={`Previous ${view}`}>
            <ChevronLeft className="size-4" aria-hidden />
          </Link>
          <Link href={href({ date: today })} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Today
          </Link>
          <Link href={href({ date: range.next })} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label={`Next ${view}`}>
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        </nav>
        <h2 id="calendar-heading" className="text-[17px] font-bold">
          {heading}
        </h2>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-ink-2">
            Team
            <Select value={team ?? ""} onChange={(e) => router.push(href({ team: e.target.value || null }))} className="h-9 w-auto">
              <option value="">All teams</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-ink-2">
            Engineer
            <Select value={engineer ?? ""} onChange={(e) => router.push(href({ engineer: e.target.value || null }))} className="h-9 w-auto">
              <option value="">Everyone</option>
              {engineers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </label>
          {view !== "month" && (
            <nav aria-label="Layout" className="flex rounded-md border p-0.5">
              {(
                [
                  [null, "Calendar"],
                  ["engineer", "Engineers"],
                ] as const
              ).map(([by, label]) => (
                <Link
                  key={label}
                  href={href({ by })}
                  aria-current={(by === "engineer") === byEngineer ? "page" : undefined}
                  className={cn(
                    "rounded-[5px] px-3 py-1.5 text-sm font-semibold text-ink-2 hover:bg-muted",
                    (by === "engineer") === byEngineer && "bg-accent-tint text-accent-strong hover:bg-accent-tint",
                  )}
                >
                  {label}
                </Link>
              ))}
            </nav>
          )}
          <nav aria-label="Calendar view" className="flex rounded-md border p-0.5">
            {(["day", "week", "month"] as const).map((v) => (
              <Link
                key={v}
                href={href({ view: v })}
                aria-current={v === view ? "page" : undefined}
                className={cn("rounded-[5px] px-3 py-1.5 text-sm font-semibold text-ink-2 capitalize hover:bg-muted", v === view && "bg-accent-tint text-accent-strong hover:bg-accent-tint")}
              >
                {v}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      {clashes > 0 && (
        <p role="alert" className="flex items-center gap-2 border-b bg-warning-tint px-4 py-2 text-sm font-semibold text-warning-text">
          <AlertTriangle className="size-4" aria-hidden />
          {clashes} booking{clashes === 1 ? " is" : "s are"} double-booked here: look for the orange outline.
        </p>
      )}

      {engineerLayout ? (
        <EngineerGrid
          days={range.days}
          today={today}
          events={events}
          engineers={engineer ? engineers.filter((u) => u.id === engineer) : engineers}
          users={users}
          onOpen={setOpenId}
          dayHref={(d) => href({ view: "day", date: d })}
        />
      ) : view === "month" ? (
        <table className="w-full table-fixed border-collapse">
          <caption className="sr-only">Bookings in {heading}</caption>
          <thead>
            <tr>
              {WEEKDAYS.map((w) => (
                <th key={w} scope="col" className="border-b py-2 text-xs font-semibold text-ink-3 uppercase">
                  {w}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: range.days.length / 7 }, (_, r) => (
              <tr key={r}>
                {range.days.slice(r * 7, r * 7 + 7).map((d) => {
                  const list = on(d);
                  const inMonth = d.slice(0, 7) === date.slice(0, 7);
                  return (
                    <td key={d} className={cn("h-28 border-r border-b p-1.5 align-top last:border-r-0", !inMonth && "bg-surface-subtle")}>
                      <Link
                        href={href({ view: "day", date: d })}
                        className={cn("mb-1 inline-flex size-7 items-center justify-center rounded-full text-xs font-semibold", d === today ? "bg-primary text-primary-foreground" : inMonth ? "text-foreground hover:bg-muted" : "text-muted-foreground")}
                        aria-label={`${day(d, { weekday: "long", day: "numeric", month: "long" })}, ${list.length} booking${list.length === 1 ? "" : "s"}`}
                      >
                        {Number(d.slice(8))}
                      </Link>
                      <div className="flex flex-col gap-1">
                        {list.slice(0, 3).map((e) => (
                          <EventChip key={e.id} e={e} compact onOpen={setOpenId} />
                        ))}
                        {list.length > 3 && (
                          <Link href={href({ view: "day", date: d })} className="px-1 text-xs font-semibold text-primary">
                            +{list.length - 3} more
                          </Link>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ) : view === "week" ? (
        <div className="grid grid-cols-7 max-lg:grid-cols-1">
          {range.days.map((d) => {
            const list = on(d);
            return (
              <section key={d} aria-label={day(d, { weekday: "long", day: "numeric", month: "long" })} className={cn("flex min-h-64 min-w-0 flex-col gap-1.5 border-r p-2 last:border-r-0 max-lg:min-h-0 max-lg:border-r-0 max-lg:border-b", ["6", "0"].includes(String(new Date(`${d}T12:00:00Z`).getUTCDay())) && "bg-surface-subtle")}>
                <Link href={href({ view: "day", date: d })} className="mb-1 flex items-baseline gap-1.5 rounded px-1 hover:bg-muted">
                  <span className="text-xs font-semibold text-ink-3 uppercase">{day(d, { weekday: "short" })}</span>
                  <span className={cn("text-lg font-bold", d === today && "text-primary")}>{Number(d.slice(8))}</span>
                </Link>
                {list.map((e) => (
                  <EventChip key={e.id} e={e} onOpen={setOpenId} />
                ))}
                {!list.length && <span className="px-1 text-xs text-muted-foreground max-lg:hidden">—</span>}
              </section>
            );
          })}
        </div>
      ) : (
        <ul className="flex flex-col gap-2 p-4">
          {on(date).map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => setOpenId(e.id)} className={cn("flex w-full flex-wrap items-baseline gap-x-4 gap-y-1 rounded-md border-l-4 px-4 py-3 text-left", TONES[e.type], e.clash && "ring-2 ring-warning")}>
                <span className="w-28 shrink-0 text-sm font-semibold">{e.time ?? (e.dates.length > 1 ? `Day ${e.dates.indexOf(date) + 1} of ${e.dates.length}` : "All day")}</span>
                <span className="font-semibold">{e.title}</span>
                <span className="text-sm">{[e.customer, e.address].filter(Boolean).join(" · ")}</span>
                {e.people.length > 0 && <span className="text-sm opacity-80">{e.people.map((p) => p.name).join(", ")}</span>}
              </button>
            </li>
          ))}
          {!on(date).length && <li className="py-8 text-center text-sm text-muted-foreground">Nothing booked{team ? " for this team" : ""}.</li>}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-4 border-t px-4 py-2.5 text-xs text-ink-3">
        {LEGEND.map(([t, label]) => (
          <span key={t} className="inline-flex items-center gap-1.5">
            <span className={cn("size-3 rounded-[3px] border-l-4", TONES[t])} aria-hidden />
            {label}
          </span>
        ))}
      </div>

      <EventDetails e={open} teams={teams} users={users} onClose={() => setOpenId(null)} onMoved={(d) => router.push(href({ date: d }))} />
    </section>
  );
}

function EventChip({ e, compact, onOpen, drag }: { e: CalendarEvent; compact?: boolean; onOpen: (id: string) => void; drag?: { userId: string | null; date: string } }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(e.id)}
      draggable={Boolean(drag)}
      onDragStart={
        drag
          ? (ev) => {
              ev.dataTransfer.setData("text/booking", e.id);
              ev.dataTransfer.setData("text/from-user", drag.userId ?? "");
              ev.dataTransfer.setData("text/from-date", drag.date);
              ev.dataTransfer.effectAllowed = "move";
            }
          : undefined
      }
      className={cn(
        "w-full min-w-0 rounded-[6px] border-l-4 px-2 text-left leading-snug",
        compact ? "py-0.5 text-xs" : "py-1.5 text-[13px]",
        TONES[e.type],
        e.clash && "ring-2 ring-warning",
      )}
    >
      <span className="block truncate font-semibold">
        {e.responses.some((r) => r.response === "declined") ? (
          <span className="text-destructive" title="Declined by an installer">
            ✕<span className="sr-only">Declined:</span>{" "}
          </span>
        ) : e.responses.length > 0 ? (
          <span title="Accepted">
            ✓<span className="sr-only">Accepted:</span>{" "}
          </span>
        ) : null}
        {e.startTime && <span className="font-normal">{e.startTime} </span>}
        {e.title}
      </span>
      {!compact && (e.customer || e.address) && <span className="block truncate">{[e.customer, e.address].filter(Boolean).join(" · ")}</span>}
      {!compact && e.people.length > 0 && <span className="block truncate opacity-80">{e.people.map((p) => p.name).join(", ")}</span>}
    </button>
  );
}

/** The booking's details in a dialog (Escape or Close shuts it), with Reschedule and Notify customer. */
function EventDetails({
  e,
  teams,
  users,
  onClose,
  onMoved,
}: {
  e: CalendarEvent | null;
  teams: { id: string; name: string }[];
  users: Person[];
  onClose: () => void;
  onMoved: (date: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState<FormState>({});
  const [pending, start] = useTransition();
  const id = e?.id ?? null;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (id && !d.open) d.showModal();
    if (!id && d.open) d.close();
    setNotice({});
  }, [id]);

  const fmt = (d: string) => day(d, { weekday: "short", day: "numeric", month: "short" });
  const when = e ? (e.dates.length > 1 ? `${fmt(e.dates[0]!)} to ${fmt(e.dates.at(-1)!)} (${e.dates.length} days)` : `${fmt(e.dates[0]!)}${e.time ? `, ${e.time}` : ", all day"}`) : "";

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="event-title" className="m-auto w-[min(520px,calc(100vw-32px))] rounded-xl border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40">
      {e && (
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start gap-3">
            <span className={cn("mt-1 size-3 shrink-0 rounded-[3px] border-l-4", TONES[e.type])} aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 id="event-title" className="text-lg font-bold">
                {e.title}
              </h2>
              <p className="text-sm text-ink-3">{when}</p>
            </div>
            <button type="button" onClick={() => ref.current?.close()} className="rounded-md p-1 hover:bg-muted" aria-label="Close">
              <X className="size-5" aria-hidden />
            </button>
          </div>

          <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-sm">
            {e.customer && (
              <>
                <dt className="text-ink-3">Customer</dt>
                <dd className="font-medium">{e.customer}</dd>
              </>
            )}
            {e.address && (
              <>
                <dt className="text-ink-3">Address</dt>
                <dd>{e.address}</dd>
              </>
            )}
            {e.people.map((p, i) => (
              <span key={i} className="contents">
                <dt className="text-ink-3">{ROLE_LABELS[p.role] ?? p.role}</dt>
                <dd>{p.name}</dd>
              </span>
            ))}
            {e.people.length > 0 && (
              <>
                <dt className="text-ink-3">Installers</dt>
                <dd>
                  {e.responses.length ? (
                    <ul>
                      {e.responses.map((r, i) => (
                        <li key={i} className={r.response === "declined" ? "font-semibold text-destructive" : "text-success"}>
                          {r.name}: {r.response === "accepted" ? "accepted" : `declined (${r.reason})`}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-muted-foreground">Waiting for them to accept in the app</span>
                  )}
                </dd>
              </>
            )}
            <dt className="text-ink-3">Customer told</dt>
            <dd>{e.confirmedAt ? "Confirmed the dates" : e.notifiedAt ? `Sent ${new Date(e.notifiedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : "Not yet"}</dd>
            {e.notes && (
              <>
                <dt className="text-ink-3">Notes</dt>
                <dd className="whitespace-pre-line">{e.notes}</dd>
              </>
            )}
          </dl>
          {e.clash && (
            <p className="flex items-center gap-2 rounded-md bg-warning-tint px-3 py-2 text-sm font-semibold text-warning-text">
              <AlertTriangle className="size-4" aria-hidden /> Someone on this booking is double-booked.
            </p>
          )}

          <PeopleForm key={`people-${e.id}`} e={e} teams={teams} users={users} />

          <ActionForm
            key={e.id}
            action={async (prev, form) => {
              const r = await rescheduleBookingAction(e.id, prev, form);
              if (!r.error) onMoved(String(form.get("date")));
              return r;
            }}
            className="flex flex-col gap-3 rounded-lg border p-3"
          >
            <h3 className="text-sm font-bold">Reschedule</h3>
            <div className="flex flex-wrap items-end gap-3">
              <Field label={e.dates.length > 1 ? "New first day" : "New date"} htmlFor="rs-date">
                <Input id="rs-date" name="date" type="date" defaultValue={e.dates[0]} required className="w-44" />
              </Field>
              {!e.allDay && (
                <Field label="Time" htmlFor="rs-time">
                  <Input id="rs-time" name="time" type="time" defaultValue={e.startTime ?? ""} className="w-32" />
                </Field>
              )}
              {e.type === "install" && teams.length > 0 && (
                <Field label="Team" htmlFor="rs-team">
                  <Select id="rs-team" name="team_id" defaultValue={e.teamId ?? ""} className="w-48">
                    <option value="">No team</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <SubmitButton pendingText="Moving…">Move</SubmitButton>
            </div>
          </ActionForm>

          <div className="flex flex-wrap items-center gap-2">
            {e.projectId && (
              <Button
                variant="outline"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    setNotice(await notifyBookingCustomerAction(e.id));
                  })
                }
              >
                {pending ? "Sending…" : "Notify customer"}
              </Button>
            )}
            {e.projectId && (
              <Link href={`/projects/${e.projectId}/schedule`} className={buttonVariants({ variant: "ghost" })}>
                Open project
              </Link>
            )}
          </div>
          <FormMessage state={notice} />
        </div>
      )}
    </dialog>
  );
}

/** Who's on the booking: team, electrician and engineers for installs; engineers for tasks; one surveyor or scaffolder. */
function PeopleForm({ e, teams, users }: { e: CalendarEvent; teams: { id: string; name: string }[]; users: Person[] }) {
  const staff = users.filter((u) => u.role !== "subcontractor");
  const pick = (name: string, label: string, list: Person[], value: string | null) => (
    <Field label={label} htmlFor={`pp-${name}`}>
      <Select id={`pp-${name}`} name={name} defaultValue={value ?? ""} className="w-52">
        <option value="">None</option>
        {list.map((u) => (
          <option key={u.id} value={u.id}>
            {u.full_name}
          </option>
        ))}
      </Select>
    </Field>
  );
  return (
    <ActionForm action={(prev, form) => saveBookingPeopleAction(e.id, prev, form)} className="flex flex-col gap-3 rounded-lg border p-3">
      <h3 className="text-sm font-bold">People</h3>
      <div className="flex flex-wrap items-end gap-3">
        {e.type === "install" && teams.length > 0 && (
          <Field label="Install team" htmlFor="pp-team">
            <Select id="pp-team" name="team_id" defaultValue={e.assigned.teamId ?? ""} className="w-52">
              <option value="">None</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {e.type === "install" && pick("electrician_id", "Electrician sign-off", staff, e.assigned.electricianId)}
        {e.type === "survey" && pick("surveyor_id", "Surveyor", staff, e.assigned.surveyorId)}
        {(e.type === "scaffold_up" || e.type === "scaffold_down") &&
          pick(
            "scaffolder_id",
            "Scaffolder",
            users.filter((u) => u.role === "subcontractor"),
            e.assigned.scaffolderId,
          )}
      </div>
      {(e.type === "install" || e.type === "task") && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Engineers</legend>
          <div className="flex flex-wrap gap-2">
            {users.map((u) => (
              <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-sm has-checked:border-primary has-checked:bg-accent-tint">
                <input type="checkbox" name="engineer_ids" value={u.id} defaultChecked={e.assigned.engineerIds.includes(u.id)} className="size-4 accent-primary" />
                {u.full_name}
                {u.role === "subcontractor" && <span className="text-xs text-muted-foreground">(subcontractor)</span>}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div>
        <SubmitButton pendingText="Saving…">Save people</SubmitButton>
      </div>
    </ActionForm>
  );
}

/**
 * Schedule by engineer: a row per engineer (and Not assigned), a column per
 * day. Drag a job to another engineer or day to hand it over or move it;
 * the booking's People and Reschedule forms are the keyboard alternative.
 */
function EngineerGrid({
  days,
  today,
  events,
  engineers,
  users,
  onOpen,
  dayHref,
}: {
  days: string[];
  today: string;
  events: CalendarEvent[];
  engineers: { id: string; name: string; teamId: string | null }[];
  users: Person[];
  onOpen: (id: string) => void;
  dayHref: (d: string) => string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const names = new Map(users.map((u) => [u.id, u.full_name]));
  // Team members count as on a job their team is booked for.
  const everyone = users.map((u) => ({
    id: u.id,
    name: u.full_name,
    teamId: u.team_id,
  }));
  const listed = new Set(engineers.map((e) => e.id));
  const rows = engineerGrid(
    days,
    events.map((e) => ({
      id: e.id,
      dates: e.dates,
      assignments: e.assignments,
    })),
    [...engineers, ...everyone.filter((u) => !listed.has(u.id) && events.some((e) => e.assignments.some((a) => a.userId === u.id)))],
    names,
  ).filter((r) => r.id === null || listed.has(r.id) || days.some((d) => r.cells[d]!.length));
  const byId = new Map(events.map((e) => [e.id, e]));
  const cols = `minmax(140px, 0.9fr) repeat(${days.length}, minmax(${days.length > 1 ? 120 : 240}px, 1fr))`;

  const drop = (ev: React.DragEvent<HTMLDivElement>, userId: string | null, date: string) => {
    ev.preventDefault();
    setOver(null);
    const id = ev.dataTransfer.getData("text/booking");
    if (!id) return;
    const fromUserId = ev.dataTransfer.getData("text/from-user") || null;
    const fromDate = ev.dataTransfer.getData("text/from-date");
    if (fromUserId === userId && fromDate === date) return;
    start(async () => {
      const r = await dragBookingToEngineerAction(id, {
        fromDate,
        toDate: date,
        fromUserId,
        toUserId: userId,
      });
      setError(r.error ?? null);
      router.refresh();
    });
  };

  return (
    <div className={cn("overflow-x-auto", pending && "opacity-70")}>
      {error && (
        <p role="alert" className="border-b bg-red-50 px-4 py-2 text-sm text-red-900">
          {error}
        </p>
      )}
      <div role="table" aria-label="Bookings by engineer" className="min-w-[760px]">
        <div role="row" className="grid border-b bg-surface-subtle text-[13px] font-semibold text-ink-2" style={{ gridTemplateColumns: cols }}>
          <span role="columnheader" className="px-3.5 py-2.5">
            Engineer
          </span>
          {days.map((d) => (
            <Link role="columnheader" key={d} href={dayHref(d)} className={cn("border-l px-3.5 py-2.5 hover:bg-muted", d === today && "text-primary")}>
              {day(d, { weekday: "short", day: "numeric" })}
            </Link>
          ))}
        </div>
        {rows.map((r) => (
          <div role="row" key={r.id ?? "none"} className="grid border-b last:border-b-0" style={{ gridTemplateColumns: cols }}>
            <span role="rowheader" className={cn("flex items-center px-3.5 py-3 text-sm font-semibold", r.id === null && "text-ink-3")}>
              {r.name}
            </span>
            {days.map((d) => {
              const key = `${r.id ?? "none"}:${d}`;
              const list = r.cells[d]!.map((id) => byId.get(id)!)
                .filter(Boolean)
                .sort(byTime);
              return (
                <div
                  role="cell"
                  key={d}
                  aria-label={`${r.name}, ${day(d, { weekday: "long", day: "numeric", month: "long" })}: ${list.length ? list.map((e) => e.title).join(", ") : "free"}`}
                  className={cn(
                    "flex min-h-16 min-w-0 flex-col gap-1 border-l p-1.5",
                    ["6", "0"].includes(String(new Date(`${d}T12:00:00Z`).getUTCDay())) && "bg-surface-subtle",
                    over === key && "bg-accent-tint/60",
                  )}
                  data-testid={`cell-${r.name}-${d}`}
                  onDragOver={(ev) => {
                    if (ev.dataTransfer.types.includes("text/booking")) {
                      ev.preventDefault();
                      setOver(key);
                    }
                  }}
                  onDragLeave={() => setOver((o) => (o === key ? null : o))}
                  onDrop={(ev) => drop(ev, r.id, d)}
                >
                  {list.map((e) => (
                    <EventChip key={e.id} e={e} compact={days.length > 1} onOpen={onOpen} drag={{ userId: r.id, date: d }} />
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="border-t px-4 py-2 text-xs text-ink-3">
        Drag a job onto another engineer or day to hand it over or move it. Click a job to change who&rsquo;s on it from the keyboard.
      </p>
    </div>
  );
}
