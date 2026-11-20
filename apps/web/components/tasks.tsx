"use client";

import { REMINDER_OPTIONS, TASK_BUCKET_LABELS, type ReminderKey, type TaskBucket } from "@goinstall/core";
import { Bell, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { FormMessage, type FormState } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { createTaskAction, deleteTaskAction, setTaskDoneAction, updateTaskAction } from "@/lib/actions/tasks";
import { cn } from "@/lib/utils";

export interface TaskRow {
  id: string;
  title: string;
  notes: string | null;
  assignedTo: string;
  assignee: string;
  contactId: string | null;
  contactName: string | null;
  projectId: string | null;
  site: string | null;
  done: boolean;
  bucket: TaskBucket;
  dueText: string | null;
  remindText: string | null;
  dueLocal: string;
  remindLocal: string;
  reminder: ReminderKey;
}

type Staff = { id: string; full_name: string };

/** Add or edit a task. On a contact or project it's linked there. */
export function TaskForm({ staff, me, link, task, onDone }: { staff: Staff[]; me: string; link?: { contactId?: string; projectId?: string }; task?: TaskRow; onDone?: () => void }) {
  const id = useId();
  const [reminder, setReminder] = useState<ReminderKey>(task?.reminder ?? "none");
  const action = task ? updateTaskAction.bind(null, task.id) : createTaskAction;
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();
  // Submitted by hand (not a form action) so what's typed stays put when there's an error.
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        start(async () => {
          const r = await action({}, data);
          setState(r);
          if (r.message) {
            if (!task) {
              form.reset();
              setReminder("none");
            }
            onDone?.();
          }
        });
      }}
      className="flex flex-col gap-3"
    >
      {link?.contactId && <input type="hidden" name="contact_id" value={link.contactId} />}
      {link?.projectId && <input type="hidden" name="project_id" value={link.projectId} />}
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-title`}>Task</Label>
        <Input id={`${id}-title`} name="title" required maxLength={200} defaultValue={task?.title} placeholder="e.g. Call back about the battery quote" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-due`}>Due (optional)</Label>
          <Input id={`${id}-due`} name="due_at" type="datetime-local" defaultValue={task?.dueLocal} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-reminder`}>Reminder</Label>
          <Select id={`${id}-reminder`} name="reminder" value={reminder} onChange={(e) => setReminder(e.target.value as ReminderKey)}>
            {REMINDER_OPTIONS.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-who`}>For</Label>
          <Select id={`${id}-who`} name="assigned_to" defaultValue={task?.assignedTo ?? me}>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id === me ? `${s.full_name} (me)` : s.full_name}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {reminder === "custom" && (
        <div className="grid gap-1.5 sm:max-w-xs">
          <Label htmlFor={`${id}-remind`}>Remind me at</Label>
          <Input id={`${id}-remind`} name="remind_at" type="datetime-local" required defaultValue={task?.remindLocal} />
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-notes`}>Notes (optional)</Label>
        <Textarea id={`${id}-notes`} name="notes" rows={2} maxLength={4000} defaultValue={task?.notes ?? ""} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {task ? "Save task" : "Add task"}
        </Button>
        {task && (
          <Button type="button" size="sm" variant="outline" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
      <FormMessage state={state} />
    </form>
  );
}

function TaskItem({ t, staff, me, showAbout }: { t: TaskRow; staff: Staff[]; me: string; showAbout: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [done, setDone] = useState(t.done);
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});
  const run = (fn: () => Promise<FormState>) =>
    start(async () => {
      const r = await fn();
      setState(r.error ? r : {});
      router.refresh();
    });
  const about = t.projectId ? { href: `/projects/${t.projectId}`, text: [t.site, t.contactName].filter(Boolean).join(" · ") || "Project" } : t.contactId ? { href: `/contacts/${t.contactId}`, text: t.contactName ?? "Contact" } : null;
  return (
    <li className="flex flex-col gap-2 border-b border-divider py-3 last:border-0" data-testid="task">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={done}
          disabled={pending}
          onChange={(e) => {
            const v = e.target.checked;
            setDone(v);
            run(async () => {
              const r = await setTaskDoneAction(t.id, v);
              if (r.error) setDone(!v);
              return r;
            });
          }} aria-label={`Done: ${t.title}`} className="mt-1 size-4 accent-primary" />
        <div className="min-w-0 flex-1">
          <p className={cn("font-semibold", done && "text-ink-3 line-through")}>{t.title}</p>
          <p className="flex flex-wrap gap-x-3 text-[13px] text-ink-3">
            {t.dueText && <span className={cn(t.bucket === "overdue" && "font-semibold text-red-700")}>{t.bucket === "overdue" ? `Overdue: was due ${t.dueText}` : `Due ${t.dueText}`}</span>}
            {t.remindText && (
              <span className="inline-flex items-center gap-1">
                <Bell className="size-3.5" aria-hidden />
                {t.remindText}
              </span>
            )}
            <span>{t.assignedTo === me ? "For me" : `For ${t.assignee}`}</span>
            {showAbout && about && (
              <Link href={about.href} className="font-medium text-primary hover:underline">
                {about.text}
              </Link>
            )}
          </p>
          {t.notes && <p className="mt-1 text-sm whitespace-pre-line">{t.notes}</p>}
        </div>
        <Button type="button" size="icon" variant="ghost" aria-label={`Edit ${t.title}`} onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
          <Pencil className="size-4" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={`Delete ${t.title}`}
          disabled={pending}
          onClick={() => {
            if (window.confirm(`Delete the task "${t.title}"?`)) run(() => deleteTaskAction(t.id));
          }}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
      {editing && (
        <div className="ml-7 rounded-md border p-3">
          <TaskForm
            staff={staff}
            me={me}
            task={t}
            onDone={() => {
              setEditing(false);
              router.refresh();
            }}
          />
        </div>
      )}
      <FormMessage state={state} />
    </li>
  );
}

/** Tasks grouped as overdue, today, coming up, no date and done. */
export function TaskList({ tasks, staff, me, showAbout = true, empty = "No tasks." }: { tasks: TaskRow[]; staff: Staff[]; me: string; showAbout?: boolean; empty?: string }) {
  if (!tasks.length) return <p className="py-2 text-sm text-ink-3">{empty}</p>;
  const order: TaskBucket[] = ["overdue", "today", "upcoming", "someday", "done"];
  return (
    <div className="flex flex-col gap-4">
      {order.map((b) => {
        const rows = tasks.filter((t) => t.bucket === b);
        if (!rows.length) return null;
        return (
          <section key={b} aria-label={TASK_BUCKET_LABELS[b]}>
            <h3 className={cn("text-xs font-bold tracking-wide text-ink-3 uppercase", b === "overdue" && "text-red-700")}>
              {TASK_BUCKET_LABELS[b]} <span className="font-semibold">({rows.length})</span>
            </h3>
            <ul>
              {rows.map((t) => (
                <TaskItem key={t.id} t={t} staff={staff} me={me} showAbout={showAbout} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** A "Tasks" card for a contact or project: its tasks and a way to add one. */
export function TasksCard({ tasks, staff, me, link }: { tasks: TaskRow[]; staff: Staff[]; me: string; link: { contactId?: string; projectId?: string } }) {
  const [adding, setAdding] = useState(false);
  const router = useRouter();
  const open = tasks.filter((t) => !t.done).length;
  return (
    <section aria-labelledby="tasks-card-h" className="flex flex-col gap-3 rounded-[14px] border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="tasks-card-h" className="text-base font-bold">
          Tasks {open > 0 && <span className="text-sm font-semibold text-ink-3">({open} open)</span>}
        </h2>
        <Button type="button" size="sm" variant="outline" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
          {adding ? "Close" : "Add task"}
        </Button>
      </div>
      {adding && (
        <div className="rounded-md border p-3">
          <TaskForm
            staff={staff}
            me={me}
            link={link}
            onDone={() => {
              setAdding(false);
              router.refresh();
            }}
          />
        </div>
      )}
      <TaskList tasks={tasks} staff={staff} me={me} showAbout={!link.projectId} empty="No tasks yet." />
    </section>
  );
}
