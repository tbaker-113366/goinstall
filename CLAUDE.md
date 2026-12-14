# goinstall

Build spec: `docs/SPEC.md`. UI designs: `docs/design/` (match `png/`, take
spacing and colours from `html/`, tokens in `DESIGN.md`); agreed schema:
`docs/DATA-MODEL.md`. Build in the phases it lists; finish and confirm
each phase before starting the next. Ask the business about anything listed
under Open questions rather than assuming (especially MCS tables and EV
design rules: never invent rule values).

## Decisions from the business

- WhatsApp is deferred (October 2026): don't build or show it until asked.
  The `whatsapp` message channel stays in the schema for later.
- Email sends through Resend from `EMAIL_FROM` with the company's name;
  replies go to the sending staff member (reply-to). Inbound email later.
- Install checklists: GoInstall drafts starter steps (marked as drafts,
  editable in Settings); test readings have no default values.
- Installer app: iOS and Android from launch (one Expo codebase).
- Surveys: EV chargers and solar & battery are separate surveys, each with
  its own questions, photos, link and status (`survey_kind`); a project with
  both gets two.
- Paperwork (phase 6): DNO forms follow the ENA standard forms (G98 Form A,
  G99, Connect Direct EV/heat pump); store the DNO reference and portal link,
  no automated submission. MCS: a pre-filled summary to copy into the MCS
  Installation Database, then store the certificate number and PDF. EIC: a
  test-readings sheet for the electrician's certificate software, then upload
  the signed EIC. No supplier API adapter until access is agreed.
- Notifications: in-app, email and SMS, internal (team) and external
  (customer). Each company picks channels per event in Settings ›
  Notifications; customer reminder timings are off until the company sets
  them.
- SMS is a paid add-on: a Stripe subscription on GoInstall's account
  (monthly fee plus a text allowance, extra texts on the next invoice) and
  the company's own UK number on a Twilio subaccount. Prices come from
  `SMS_PLAN_*` env settings: never invent them. GoInstall staff
  (`PLATFORM_ADMIN_EMAILS`) attach the number at `/platform/sms` once
  Twilio approves the business.
- Installers accept or decline each job in the app (a decline needs a
  reason); the office sees answers on the Schedule and is notified. Moving
  a job asks again. Installers don't create bookings themselves.
- Office ↔ installer messages are per job (app Messages tab, project Install
  tab) and never reach the customer.
- Push notifications: the "In-app" channel also pushes to the phones of
  people signed in to the installer app (Expo push). Needs the app linked to
  an Expo project (EAS) before phones can register.
- General electrical work: the "electrical" product. The job is described in
  words (`projects.work_description`), not job-type drop-downs. Electrical-only
  projects have no survey or design step for now; notes, photos and drawings
  go on the project as attachments, and proposals are built by hand.
- Job length is flexible: a project has an estimated length in hours, working
  days or working weeks, and installs are booked the same way (hours are timed
  from a start time). Any number of engineers can be put on a booking (role
  `engineer`), alongside the team and the electrician sign-off.
- EV design (December 2026): no map. The EV Design tab is filled in from the
  survey (answers and photos beside it): charger, supply and cable checks
  with the cable length typed in (the survey's run to start), and a Kit list
  of catalogue items with quantities (`ev_designs.kit`). Kit items go on the
  proposal in the EV section (labour under Installation); "Create proposal"
  saves and builds it from the design.
- Scaffold up/down bookings are for solar projects only.
- Terms and conditions: text and/or a PDF in Settings › Terms & conditions,
  attached to every proposal (and its email) and accepted on signing.
- Proposal template (Settings › Proposal template): a front cover and
  sections around the quote (cover letter, About us, testimonials, featured
  work, accreditations, text, images, "Your savings"), ordered and switched
  on by the company; empty sections are left out. The cover has a style
  (overlay, plain, split, panel) and a colour (the brand colour by default).
  Each draft can be customised before it's sent (proposal page › Layout ›
  Customise layout, admins and office): its own copy
  (`proposals.template_custom`), kept when sent and carried to the next
  version; "Use the company template" goes back. Otherwise drafts use the
  current template; sent proposals keep theirs. "Your savings" moves the
  bills, 20-year figures and carbon out of the quote (solar only; left out
  without savings figures). The cover letter's {first_name}, {name} and
  {address} are filled in and it's signed by name and role.
- Schedule: one calendar (day / week / month) with a team filter; clicking a
  booking shows it with Reschedule and Notify customer.
  Engineers layout (day/week, `?by=engineer`): a row per installer or
  subcontractor (plus Not assigned; team members count as on their team's
  jobs). Drag a job onto another engineer or day to hand it over or move it
  (surveys change surveyor, scaffold the scaffolder); an Engineer filter sits
  beside the team filter, and the booking pop-up has People to change who's
  on it (team, electrician, engineers, surveyor, scaffolder). Changes notify
  them and ask for an accept again.
- Project tabs: Schedule (bookings written like calendar invites: type,
  title, when, where, guests, description; any booking type incl. "Other
  visit") and Handover (installer photos, checklist readings, electrical
  test results, office uploads, paperwork, generate and send the pack).
- Invoices: a project Invoices tab (and an Invoices page across projects)
  once the quote is accepted: deposit, stage payments, balance and extra
  work; PDF, email with pay link, record payment, void. Admins can delete
  an invoice with nothing paid against it (deleted in Xero if a draft there,
  voided if approved); paid invoices are kept.
- Electrical test results: per distribution board, the fields of the EIC
  continuation sheet (circuit details and test results); installers fill
  them in the app, the office can edit; values are text, nothing pre-filled.
- Tasks: to-dos with a due time and reminder for admins and office staff
  (Tasks page, and a Tasks card on contacts and projects). Reminders go in
  the app and by email (Settings › Notifications). Supabase pg_cron calls
  `/api/cron/tasks` every 5 minutes (Vercel Hobby crons are daily only).
- Sign-up: production runs with `SIGNUP_EMAIL_CONFIRMATION=off` for now
  (internal use): accounts are created confirmed and signed straight in.
  Remove it before opening sign-ups to other installers.
- Calendar sync: a private iCal feed link per team (Google, Outlook and
  Apple subscribe to it). Next: each person can connect Google Calendar and
  their bookings are pushed to it (option A; busy times later).
- Xero (November 2026): each company connects its own organisation in
  Settings › Integrations. Invoices go to Xero when raised (approved by
  default, or draft), with payments and voids; payments made in Xero come
  back daily or on "Check Xero for payments". Account codes and tax types are
  chosen by the company from its own Xero. Needs `XERO_CLIENT_ID`,
  `XERO_CLIENT_SECRET` and `INTEGRATION_TOKEN_KEY`; granular scopes
  (`XERO_SCOPES` overrides them).

- Solar designer sunlight: "Sunlight per panel" colours and labels each
  panel (yearly kWh, % of the best roof spot) from Google's annual flux map
  (Solar API dataLayers, one billed call per project, kept 30 days). It's a
  guide for placing panels; quote figures stay on the MCS method.
- Solar designer drawing: roofs are drawn corner by corner on the photo
  (gutter edge first, which sets the facing), then "Fill panels"; corners
  can be dragged or moved with the arrow keys. Admins can pick a panel
  straight from the product library. Full screen is remembered per device.
  "3D view" shows Google's photorealistic 3D of the site to look at (needs
  the Map Tiles API on the browser key); panels are placed on the plan only.
  The designer opens on the site photo, zooming to 16×: Google's Solar API
  aerial photo (about 10 cm a pixel where Google has it, fetched with the
  sunlight map on first open: one billed call kept 30 days) over the Static
  Maps zoom-20/21 pictures. "Map" switches to the live Google map, which can't
  zoom as far. New designs start with no roof faces (the business asked):
  Google's outlines are a button under Roof faces, and "Remove all roof faces"
  clears them.
  Panels: drag a box on a roof (or Shift/Ctrl-click) to select several, then
  Delete / Remove or "Put on string"; with the Panels tool, press on a panel
  and drag to add copies in a line or block. Trackpad scrolling pans the
  photo, the mouse wheel and pinch zoom on the pointer; right/middle-drag or
  Space-drag pans with any tool.

## Environments

- Staging: Vercel `goinstall-staging` (functions in Dublin, `dub1`) on the
  Supabase project in eu-west-1. Production: Vercel `goinstall-production`
  at https://app.goinstall.io (functions in London, `lhr1`) on a London
  (eu-west-2) Supabase project. Regions are set per Vercel project, not in
  `vercel.json`. Production starts empty: no demo seed.

## Conventions

- Schema changes are new files in `supabase/migrations/` (timestamp prefix);
  never edit a migration that has been applied to a hosted project.
- Every tenant table: `company_id` (default `private.current_company_id()`),
  `created_at`, `updated_at` (trigger), `created_by`, RLS enabled, composite
  FKs `(company_id, x_id)` to other tenant tables, and policies using
  `(select private.current_company_id())` and `private.has_role(...)`.
- Add RLS tests in `packages/db/test` for every new table.
- Calculations and workflow rules live in `packages/core` as pure functions
  with unit tests. Keep `packages/core/src/stages.ts` in step with the
  `project_stage` / `contact_stage` enums.
- Third-party services sit behind adapters in `packages/integrations`.
- Secrets in environment variables or Supabase Vault, never in client code.

## Commands

- `pnpm test`: needs `DATABASE_URL` pointing at a Postgres superuser
  connection (default `postgres://postgres:postgres@localhost:5432/postgres`).
- `pnpm typecheck`
- `pnpm --filter @goinstall/db reset-dev` then `pnpm --filter @goinstall/db codegen`
  after schema changes.
- `cd apps/web && pnpm e2e` (here: `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium`).

## Web console

- Next.js 16 (read `apps/web/node_modules/next/dist/docs` before using an API;
  middleware is `proxy.ts`, request APIs are async).
- Read and write for users only through `asUser()` in `apps/web/lib/auth.ts`
  (RLS applies). `withService` is for onboarding, webhooks and public routes
  that have done their own checks.
- UI components follow shadcn/ui layout in `components/ui`; keep forms
  accessible (labels, keyboard alternatives to drag and drop).
