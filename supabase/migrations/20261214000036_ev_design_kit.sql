-- EV designs are built from the survey without a map (December 2026): the
-- charger plus a kit list of catalogue items, each a line on the proposal.
alter table public.ev_designs
  add column kit jsonb not null default '[]'::jsonb check (jsonb_typeof(kit) = 'array');

comment on column public.ev_designs.kit is
  'Kit for the install: [{"productId": uuid, "quantity": number}], catalogue items added to the proposal.';
