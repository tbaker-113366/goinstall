import { bookingDates, bookingPeople, bookingTitle, calendarRange, ukDate, type CalendarView, type LengthUnit } from "@goinstall/core";
import { z } from "zod";
import Link from "next/link";
import { PageHeader } from "@/components/domain";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { asUser } from "@/lib/auth";
import { loadBookings, loadPeople, type ScheduleBooking } from "@/lib/schedule";
import { CalendarLink } from "./calendar-links";
import { NewBookingButton, type BookableCustomer } from "./new-booking";
import { ScheduleCalendar, type CalendarEvent } from "./schedule-calendar";

export const metadata = { title: "Schedule" };

const VIEWS = ["day", "week", "month"] as const;
const londonTime = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);

/** One calendar for every booking: day, week or month, optionally for one team. */
export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    date?: string;
    team?: string;
    week?: string;
    by?: string;
    engineer?: string;
  }>;
}) {
  const sp = await searchParams;
  const view: CalendarView = VIEWS.includes(sp.view as CalendarView) ? (sp.view as CalendarView) : "week";
  const raw = sp.date ?? sp.week; // ?week= links from before the calendar changed
  const date = raw && z.iso.date().safeParse(raw).success ? raw : ukDate(new Date());
  const range = calendarRange(view, date);
  const team = sp.team && z.uuid().safeParse(sp.team).success ? sp.team : null;
  const engineer = sp.engineer && z.uuid().safeParse(sp.engineer).success ? sp.engineer : null;
  // "Engineers": one row per engineer (day and week views).
  const byEngineer = sp.by === "engineer";

  const { bookings, people, isAdmin, projects, contacts } = await asUser(async (tx, s) => ({
    bookings: await loadBookings(tx, { from: range.from, to: range.to }),
    people: await loadPeople(tx),
    isAdmin: s.role === "admin",
    // Customers and their jobs, to book from here (most recently active first).
    contacts: await tx.selectFrom("contacts").select(["id", "name", "company_name", "town", "postcode"]).orderBy("updated_at", "desc").limit(2000).execute(),
    projects: await tx
      .selectFrom("projects as p")
      .innerJoin("contacts as c", (j) => j.onRef("c.id", "=", "p.contact_id").onRef("c.company_id", "=", "p.company_id"))
      .select(["p.id", "p.contact_id", "c.name", "p.site_address_line1", "p.site_town", "p.site_postcode", "p.products", "p.estimated_length", "p.estimated_length_unit"])
      .where("p.stage", "!=", "lost")
      .orderBy("p.updated_at", "desc")
      .limit(2000)
      .execute(),
  }));
  const customers: BookableCustomer[] = contacts.map((c) => ({
    id: c.id,
    name: c.name,
    company: c.company_name,
    place: [c.town, c.postcode].filter(Boolean).join(" ") || null,
    projects: projects
      .filter((p) => p.contact_id === c.id)
      .map((p) => ({
        id: p.id,
        customer: p.name,
        address: [p.site_address_line1, p.site_town, p.site_postcode].filter(Boolean).join(", ") || null,
        products: p.products,
        length: p.estimated_length && p.estimated_length_unit ? { value: Number(p.estimated_length), unit: p.estimated_length_unit as LengthUnit } : null,
      })),
  }));

  const members = team ? new Set(people.users.filter((u) => u.team_id === team).map((u) => u.id)) : null;
  const onTeam = (b: ScheduleBooking) => !team || b.assignments.some((a) => a.teamId === team || (a.userId && members!.has(a.userId)));
  // Engineers: installers and subcontractors (and anyone else put on a job shows up as they're booked).
  const everyone = people.users.map((u) => ({
    id: u.id,
    name: u.full_name,
    teamId: u.team_id,
  }));
  const engineers = people.users.filter((u) => u.role === "installer" || u.role === "subcontractor").map((u) => ({ id: u.id, name: u.full_name, teamId: u.team_id }));
  const peopleOn = (b: ScheduleBooking) => bookingPeople({ id: b.id, dates: [], assignments: b.assignments }, everyone).map((p) => p.userId);
  const forEngineer = (b: ScheduleBooking) => !engineer || peopleOn(b).includes(engineer);
  const events: CalendarEvent[] = bookings
    .filter((b) => onTeam(b) && forEngineer(b))
    .map((b) => ({
      id: b.id,
      type: b.type,
      title: bookingTitle(b.type, b.products, b.title),
      customer: b.contactName,
      address: b.address,
      projectId: b.projectId,
      dates: bookingDates(b.startsAt, b.endsAt),
      allDay: b.allDay,
      time: b.allDay ? null : `${londonTime(b.startsAt)}–${londonTime(b.endsAt)}`,
      startTime: b.allDay ? null : londonTime(b.startsAt),
      people: b.assignments.map((a) => ({ role: a.role, name: a.name })),
      teamId: b.assignments.find((a) => a.role === "team")?.teamId ?? null,
      assignments: b.assignments.map((a) => ({
        role: a.role,
        teamId: a.teamId,
        userId: a.userId,
      })),
      assigned: {
        teamId: b.assignments.find((a) => a.role === "team")?.teamId ?? null,
        electricianId: b.assignments.find((a) => a.role === "electrician")?.userId ?? null,
        surveyorId: b.assignments.find((a) => a.role === "surveyor")?.userId ?? null,
        scaffolderId: b.assignments.find((a) => a.role === "scaffolder")?.userId ?? null,
        engineerIds: b.assignments.filter((a) => a.role === "engineer" && a.userId).map((a) => a.userId!),
      },
      status: b.status,
      notifiedAt: b.customerNotifiedAt?.toISOString() ?? null,
      confirmedAt: b.customerConfirmedAt?.toISOString() ?? null,
      clash: b.clashes.length > 0,
      notes: b.notes,
      responses: b.responses,
    }));

  return (
    <>
      <PageHeader
        title="Schedule"
        description="Every survey, installation and scaffold booking. Click a booking to see it, change who's on it, move it or tell the customer. Engineers shows a row per engineer: drag a job to another engineer or day."
        actions={
          <>
            <Link href="/my-calendar" className={buttonVariants({ variant: "outline" })}>
              My Google Calendar
            </Link>
            <NewBookingButton customers={customers} people={people} date={date} />
          </>
        }
      />
      <div className="flex flex-col gap-6">
        <ScheduleCalendar
          view={view}
          date={date}
          today={ukDate(new Date())}
          range={range}
          events={events}
          teams={people.teams.map((t) => ({ id: t.id, name: t.name }))}
          team={team}
          engineers={engineers}
          users={people.users.map((u) => ({
            id: u.id,
            full_name: u.full_name,
            role: u.role,
            team_id: u.team_id,
          }))}
          engineer={engineer}
          byEngineer={byEngineer}
        />
        {isAdmin && people.teams.length > 0 && (
          <Card>
            <CardHeader className="flex-col items-start">
              <CardTitle>Team calendars</CardTitle>
              <p className="text-sm text-ink-3">Each team gets a private link its members can subscribe to in Google, Outlook or Apple Calendar. Bookings appear within a few hours of changing.</p>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {people.teams.map((t) => (
                  <CalendarLink key={t.id} teamId={t.id} teamName={t.name} hasLink={Boolean(t.calendar_nonce)} />
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
