import Link from "next/link";
import { PageHeader } from "@/components/domain";
import { TaskForm, TaskList } from "@/components/tasks";
import { asUser } from "@/lib/auth";
import { listTasks, taskStaff } from "@/lib/task-list";
import { cn } from "@/lib/utils";

export const metadata = { title: "Tasks" };

/** Everyone's to-dos with reminders: yours by default, or the whole team's. */
export default async function TasksPage({ searchParams }: { searchParams: Promise<{ who?: string; show?: string }> }) {
  const sp = await searchParams;
  const everyone = sp.who === "everyone";
  const showDone = sp.show === "done";
  const { tasks, staff, me } = await asUser(
    async (tx, s) => ({
      tasks: await listTasks(tx, { assignedTo: everyone ? undefined : s.userId, done: showDone }),
      staff: await taskStaff(tx),
      me: s.userId,
    }),
    ["admin", "office"],
  );
  const href = (o: { who?: string; show?: string }) => {
    const q = new URLSearchParams({ ...(everyone ? { who: "everyone" } : {}), ...(showDone ? { show: "done" } : {}), ...o });
    for (const [k, v] of [...q]) if (!v) q.delete(k);
    return q.size ? `/tasks?${q}` : "/tasks";
  };
  const tab = (active: boolean) => cn("h-[34px] rounded-[7px] px-3.5 text-[13px] leading-[34px] font-semibold text-ink-3 hover:text-foreground", active && "bg-card text-foreground shadow-[0_1px_2px_rgba(16,24,40,0.1)]");
  const overdue = tasks.filter((t) => t.bucket === "overdue").length;
  return (
    <>
      <PageHeader title="Tasks" description={showDone ? "Ticked off." : `${tasks.length} to do${overdue ? `, ${overdue} overdue` : ""}. Reminders come to you in the app and by email.`} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav aria-label="Whose tasks" className="flex rounded-[9px] bg-divider p-[3px]">
          <Link href={href({ who: "" })} aria-current={!everyone ? "page" : undefined} className={tab(!everyone)}>
            Mine
          </Link>
          <Link href={href({ who: "everyone" })} aria-current={everyone ? "page" : undefined} className={tab(everyone)}>
            Everyone
          </Link>
        </nav>
        <nav aria-label="Open or done" className="flex rounded-[9px] bg-divider p-[3px]">
          <Link href={href({ show: "" })} aria-current={!showDone ? "page" : undefined} className={tab(!showDone)}>
            To do
          </Link>
          <Link href={href({ show: "done" })} aria-current={showDone ? "page" : undefined} className={tab(showDone)}>
            Done
          </Link>
        </nav>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-label="Task list" className="rounded-[14px] border bg-card p-5">
          <TaskList tasks={tasks} staff={staff} me={me} empty={showDone ? "Nothing ticked off yet." : "Nothing to do. Add a task, or add one from a contact or project."} />
        </section>
        <section aria-labelledby="new-task-h" className="h-fit rounded-[14px] border bg-card p-5">
          <h2 id="new-task-h" className="mb-3 text-base font-bold">
            New task
          </h2>
          <TaskForm staff={staff} me={me} />
        </section>
      </div>
    </>
  );
}
