import { PROJECT_STAGES, stageLabel, type ProjectStage } from "@goinstall/core";
import { Plus } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/domain";
import { ProjectsKanban } from "@/components/projects-kanban";
import { ProjectsTable } from "@/components/projects-table";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { setProjectsViewAction } from "@/lib/actions/crm";
import { asUser } from "@/lib/auth";
import { listProjects } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ stage?: string; q?: string; view?: string }> }) {
  const sp = await searchParams;
  const { projects, view, stage } = await asUser(async (tx, session) => {
    const me = await tx.selectFrom("users").select("preferences").where("id", "=", session.userId).executeTakeFirstOrThrow();
    // ?view= in the address wins (shareable links); otherwise the view you last chose.
    const chosen = sp.view === "list" || sp.view === "kanban" ? sp.view : ((me.preferences ?? {}) as { projects_view?: string }).projects_view;
    const view: "list" | "kanban" = chosen === "kanban" ? "kanban" : "list";
    // The board shows every stage as a column, so the stage filter is for the list.
    const stage = view === "list" && [...PROJECT_STAGES, "lost"].includes(sp.stage ?? "") ? (sp.stage as ProjectStage) : undefined;
    return { projects: await listProjects(tx, { stage, q: sp.q?.trim() || undefined, limit: view === "kanban" ? 500 : 200 }), view, stage };
  });
  const query = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string")).toString();
  return (
    <>
      <PageHeader
        title="Projects"
        description={stage ? `At ${stageLabel(stage)}` : view === "kanban" ? "Every job by stage. Drag a card, or use Move to." : "Every job, newest activity first."}
        actions={
          <>
            <div role="group" aria-label="View" className="flex rounded-[9px] bg-divider p-[3px]">
              {(["list", "kanban"] as const).map((v) => (
                <form key={v} action={setProjectsViewAction.bind(null, v, query)}>
                  <button
                    type="submit"
                    aria-pressed={view === v}
                    className={cn("h-[34px] rounded-[7px] px-3.5 text-[13px] font-semibold text-ink-3 hover:text-foreground", view === v && "bg-card text-foreground shadow-[0_1px_2px_rgba(16,24,40,0.1)]")}
                  >
                    {v === "kanban" ? "Kanban" : "List"}
                  </button>
                </form>
              ))}
            </div>
            <Link href="/contacts/new" className={buttonVariants()}>
              <Plus aria-hidden /> New enquiry
            </Link>
          </>
        }
      />
      <form role="search" action="/projects" className="mb-4 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs text-muted-foreground">
          Search
          <Input name="q" defaultValue={sp.q} placeholder="Customer, address or postcode" className="w-64" />
        </label>
        {view === "list" && (
          <label className="grid gap-1 text-xs text-muted-foreground">
            Stage
            <Select name="stage" defaultValue={stage ?? ""} className="w-44">
              <option value="">Any</option>
              {[...PROJECT_STAGES, "lost" as const].map((s) => (
                <option key={s} value={s}>
                  {stageLabel(s)}
                </option>
              ))}
            </Select>
          </label>
        )}
        {sp.view && <input type="hidden" name="view" value={view} />}
        <Button type="submit" variant="outline">
          Filter
        </Button>
        {sp.q && (
          <Link href={sp.view ? `/projects?view=${view}` : "/projects"} className={buttonVariants({ variant: "ghost" })}>
            Clear
          </Link>
        )}
      </form>
      {view === "kanban" ? (
        <ProjectsKanban projects={projects} />
      ) : (
        <Card>
          <ProjectsTable projects={projects} />
        </Card>
      )}
    </>
  );
}
