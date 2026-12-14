-- Each proposal can be customised before it's sent (December 2026): its own
-- cover style, colour and pages, starting from the company's template.
-- proposals.template already holds the layout a sent proposal went out with;
-- template_custom marks a draft whose layout was changed for this customer,
-- so sending keeps it and the next version starts from it.
alter table public.proposals
  add column template_custom boolean not null default false;
