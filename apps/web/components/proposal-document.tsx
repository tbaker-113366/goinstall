import { customerLines, formatPence, paybackLabel, paybackYears, proposalReference, proposalTotals, SECTION_LABELS, type LineDisplay, type ProposalSection, type ProposalSurveySection, type ProposalSummary, type CoverStyle, type TemplatePageType } from "@goinstall/core";
import { AssumptionsSection, BillsSection, EnvironmentSection, FinanceSection, LayoutImage, McsSection, SystemSection } from "./proposal-sections";
import { formatDate } from "@/lib/utils";

export interface ProposalView {
  companyName: string;
  mcsNumber: string | null;
  documentPrefix: string | null;
  number: number;
  version: number;
  validUntil: Date | string | null;
  title: string;
  intro: string | null;
  contactName: string;
  depositPct: number;
  summary: ProposalSummary;
  /** Signed URL of the saved aerial layout image, when there is one. */
  layoutUrl?: string | null;
  /** Every line (totals count them all); `display` says what the customer sees. */
  lines: { id: string; section: string; description: string; quantity: number; unitPricePence: number; vatRate: number; display?: LineDisplay }[];
  terms: string | null;
  /** Products on the proposal with a photo or datasheet to show (signed URLs). */
  products?: { id: string; name: string; makeModel: string; photoUrl: string | null; datasheetUrl: string | null }[];
  /** The company's logo (signed URL), shown in place of its initials. */
  logoUrl?: string | null;
  /** From Settings › Company details. */
  about?: { text: string | null; facts: string[]; contact: string[] };
  /** The customer's survey answers by section, with the installer's note beside each. */
  survey?: ProposalSurveySection[];
  /** The company's terms PDF attached to this proposal (signed URL). */
  termsFile?: { url: string; name: string } | null;
  /** The front cover from the template (Settings › Proposal, or customised on this proposal). */
  cover?: { headline: string; subheading: string | null; imageUrl: string | null; style?: CoverStyle } | null;
  /** The cover and accent colour: the proposal's own, else the company's brand colour. */
  accent?: string | null;
  /** The pages in the company's order; "quote" is the quote itself. Without a template: the quote, then About us. */
  pages?: ProposalPageView[];
}

export interface ProposalPageView {
  id: string;
  type: TemplatePageType;
  title: string;
  intro: string | null;
  link: string | null;
  reviews: { name: string; location: string | null; rating: number | null; text: string }[];
  work: { title: string; description: string | null; photoUrl: string | null }[];
  accreditations: { name: string; number: string | null; logoUrl: string | null }[];
  images?: { url: string; caption: string | null }[];
  /** Cover letter: the text with the customer's details filled in, and who signs it. */
  body?: string | null;
  signature?: { name: string; role: string | null } | null;
}

const SECTIONS: ProposalSection[] = ["solar", "battery", "ev", "installation"];

export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter((w) => /^[A-Za-z0-9]/.test(w))
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "·"
  );
}

/** Rough roof sketch with the panel count; the real layout is on the Design tab. */
function RoofSketch({ panels }: { panels: number }) {
  const n = Math.min(panels, 24);
  const perRow = Math.min(Math.max(Math.ceil(n / 2), 1), 12);
  const rows = Math.ceil(n / perRow);
  const w = 26;
  const h = 30;
  const gap = 3;
  const startX = 165 - (perRow * (w + gap) - gap) / 2;
  const startY = 150 - rows * (h + gap);
  return (
    <svg viewBox="0 0 330 190" role="img" aria-label={`Roof sketch with ${panels} panels`} className="h-full w-full">
      <rect width="330" height="190" fill="var(--accent-tint)" />
      <path d="M40 20 H290 V170 H40 Z" fill="#b9a898" />
      <path d="M40 20 L100 110 H230 L290 20 Z M40 170 L100 110 H230 L290 170 Z" fill="#c8b8a8" />
      {Array.from({ length: n }, (_, i) => (
        <rect key={i} x={startX + (i % perRow) * (w + gap)} y={startY + Math.floor(i / perRow) * (h + gap)} width={w} height={h} rx="1.5" fill="#1e2a3e" />
      ))}
    </svg>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-[10px] bg-surface-subtle p-4">
      <span className="text-[13px] text-ink-3">{label}</span>
      <span className="text-xl font-bold tracking-[-0.01em]">{value}</span>
    </div>
  );
}

/** The proposal as the customer sees it (console preview and public page). */
export function ProposalDocument({ p }: { p: ProposalView }) {
  const totals = proposalTotals(p.lines, p.depositPct);
  const f = p.summary.finance;
  // With the customer's tariff, the finance figures; otherwise the simple estimate.
  const saving = f ? f.firstYear.totals.savingPence : (p.summary.yearlySavingPence ?? null);
  const payback = f ? (f.cashFlow.discountedPaybackYears === null ? null : paybackLabel(f.cashFlow.discountedPaybackYears)) : paybackYears(totals.totalPence, saving) ? `${paybackYears(totals.totalPence, saving)} yrs` : null;
  const tiles = [
    p.summary.annualKwh ? { label: "Generation", value: `${Math.round(p.summary.annualKwh).toLocaleString("en-GB")} kWh` } : null,
    saving ? { label: "Yearly saving", value: formatPence(Math.round(saving / 100) * 100) } : null,
    payback ? { label: "Payback", value: payback } : null,
    p.summary.kWp ? { label: "System size", value: `${Number(p.summary.kWp).toFixed(2)} kWp` } : null,
  ].filter((t): t is { label: string; value: string } => Boolean(t));

  const pages: ProposalPageView[] = p.pages ?? [
    { id: "quote", type: "quote", title: "Your quote", intro: null, link: null, reviews: [], work: [], accreditations: [] },
    { id: "about", type: "about", title: "About us", intro: null, link: null, reviews: [], work: [], accreditations: [] },
  ];
  const ref = proposalReference(p.documentPrefix, p.number, p.version);
  // With a "Your savings" page, the bills, 20-year figures and carbon move there from the quote.
  const savingsPage = pages.some((pg) => pg.type === "savings");
  const accent = p.accent && /^#[0-9a-f]{6}$/i.test(p.accent) ? p.accent : null;
  return (
    <article className="flex flex-col overflow-hidden rounded-[14px] border bg-card" aria-label="Proposal" style={accent ? ({ "--accent-brand": accent } as React.CSSProperties) : undefined}>
      {p.cover && <Cover p={p} reference={ref} accent={accent} />}
      <div className="flex flex-col gap-10 p-8 max-md:p-5">
        {!p.cover && (
  <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-6">
          <div className="flex items-center gap-3">
            {p.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.logoUrl} alt={`${p.companyName} logo`} className="h-14 max-w-[180px] object-contain" />
            ) : (
              <span aria-hidden className="grid size-11 place-items-center rounded-[10px] bg-foreground text-sm font-bold text-white">
                {initials(p.companyName)}
              </span>
            )}
            <div>
              <p className="font-bold">{p.companyName}</p>
              <p className="text-[13px] text-ink-3">{p.mcsNumber ? `MCS certified installer · ${p.mcsNumber}` : "Installer"}</p>
            </div>
          </div>
          <div className="text-right text-[13px] text-ink-3">
            <p>Proposal {proposalReference(p.documentPrefix, p.number, p.version)}</p>
            {p.validUntil && <p>Valid until {formatDate(p.validUntil, { day: "numeric", month: "long", year: "numeric" })}</p>}
          </div>
        </header>
  )}
        {pages.map((pg) => {
          switch (pg.type) {
            case "quote":
              return (
                <section key={pg.id} aria-label="Your quote" className="flex flex-col gap-6">
                  <div>
                    <h2 className="text-[22px] font-bold tracking-[-0.02em]">{p.title}</h2>
                    <p className="text-ink-3">Prepared for {p.contactName}</p>
                    {p.intro && <p className="mt-3 whitespace-pre-line text-sm text-ink-2">{p.intro}</p>}
                  </div>

                  {(p.summary.panelCount || tiles.length > 0) && (
                    <div className="grid gap-3 sm:grid-cols-[1.7fr_1fr_1fr]">
                      {p.summary.panelCount ? (
                        <div className="overflow-hidden rounded-[10px] sm:row-span-2">
                          {p.summary.layout && p.layoutUrl ? (
                            <LayoutImage layout={p.summary.layout} url={p.layoutUrl} label={`Proposed layout: ${p.summary.panelCount} panels on the aerial view of the roof`} />
                          ) : (
                            <RoofSketch panels={p.summary.panelCount} />
                          )}
                        </div>
                      ) : null}
                      {tiles.map((t) => (
                        <Tile key={t.label} {...t} />
                      ))}
                    </div>
                  )}

                  {SECTIONS.map((s) => {
                    const lines = customerLines(p.lines).filter((l) => l.section === s);
                    if (!lines.length) return null;
                    return (
                      <section key={s} aria-labelledby={`sec-${s}`}>
                        <h3 id={`sec-${s}`} className="mb-1 text-xs font-bold tracking-[0.06em] text-ink-3 uppercase">
                          {SECTION_LABELS[s]}
                        </h3>
                        <ul>
                          {lines.map((l) => {
                            const total = Math.round(l.quantity * l.unitPricePence);
                            return (
                              <li key={l.id} className="flex justify-between gap-4 border-b py-3 text-[15px]">
                                <span>
                                  {l.quantity !== 1 && !l.description.match(/^\d+\s*×/) ? `${l.quantity} × ` : ""}
                                  {l.description}
                                </span>
                                {l.display === "hide_price" ? (
                                  <span className="text-ink-3">Included</span>
                                ) : (
                                  <span className={total < 0 ? "font-medium text-primary" : "font-medium"}>{total < 0 ? `−${formatPence(-total)}` : formatPence(total)}</span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    );
                  })}

                  <dl className="ml-auto grid w-full max-w-[440px] grid-cols-[1fr_auto] gap-x-8 gap-y-1.5 text-right">
                    <dt className="text-ink-3">Subtotal</dt>
                    <dd>{formatPence(totals.subtotalPence)}</dd>
                    {totals.vatByRate.length > 1 ? (
                      totals.vatByRate.map((r) => (
                        <div key={r.rate} className="contents">
                          <dt className="text-ink-3">VAT at {r.rate}%</dt>
                          <dd>{formatPence(r.vatPence)}</dd>
                        </div>
                      ))
                    ) : (
                      <>
                        <dt className="text-ink-3">VAT{totals.vatByRate[0] ? ` at ${totals.vatByRate[0].rate}%` : ""}</dt>
                        <dd>{formatPence(totals.vatPence)}</dd>
                      </>
                    )}
                    <dt className="text-2xl font-bold">Total</dt>
                    <dd className="text-2xl font-bold" data-testid="proposal-total">
                      {formatPence(totals.totalPence)}
                    </dd>
                    {totals.depositPence > 0 && (
                      <div className="col-span-2 mt-2 flex justify-between rounded-[10px] bg-accent-tint px-4 py-2.5 font-semibold text-accent-strong">
                        <span>Deposit to confirm ({p.depositPct}%)</span>
                        <span>{formatPence(totals.depositPence)}</span>
                      </div>
                    )}
                  </dl>

                  {p.products && p.products.length > 0 && (
                    <section aria-labelledby="products-heading" className="flex flex-col gap-3 border-t pt-4">
                      <h2 id="products-heading" className="text-lg font-bold">
                        The products
                      </h2>
                      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {p.products.map((x) => (
                          <li key={x.id} className="flex gap-3 rounded-lg border p-3">
                            {x.photoUrl ? (
                              // Signed storage URLs: a plain img, not next/image.
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={x.photoUrl} alt={x.name} className="size-28 shrink-0 rounded-md bg-muted object-contain" />
                            ) : (
                              <span className="size-28 shrink-0 rounded-md bg-muted" aria-hidden />
                            )}
                            <span className="flex min-w-0 flex-col gap-1 text-sm">
                              <span className="font-semibold">{x.name}</span>
                              {x.makeModel && <span className="text-ink-3">{x.makeModel}</span>}
                              {x.datasheetUrl && (
                                <a href={x.datasheetUrl} target="_blank" rel="noopener" className="w-fit font-medium text-primary underline">
                                  Datasheet (PDF)<span className="sr-only">: {x.name}, opens in a new tab</span>
                                </a>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {p.survey && p.survey.length > 0 && (
                    <section aria-labelledby="survey-heading" className="flex flex-col gap-3 border-t pt-4">
                      <h2 id="survey-heading" className="text-lg font-bold">
                        Your survey
                      </h2>
                      <p className="-mt-2 text-sm text-ink-3">What we found at your property, with our notes.</p>
                      {p.survey.map((sec) => (
                        <div key={sec.key} className="grid gap-3 rounded-lg border p-4 md:grid-cols-2" data-testid="survey-section">
                          <div>
                            <h3 className="mb-2 font-semibold">{sec.title}</h3>
                            {sec.items.length > 0 ? (
                              <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
                                {sec.items.map((it) => (
                                  <div key={it.label} className="contents">
                                    <dt className="text-ink-3">{it.label}</dt>
                                    <dd className="whitespace-pre-line">{it.value}</dd>
                                  </div>
                                ))}
                              </dl>
                            ) : (
                              <p className="text-sm text-ink-3">No answers recorded.</p>
                            )}
                          </div>
                          <div className="rounded-md bg-surface-subtle p-3 text-sm">
                            <p className="mb-1 text-xs font-bold tracking-[0.06em] text-ink-3 uppercase">Our notes</p>
                            <p className="whitespace-pre-line">{sec.note ?? "—"}</p>
                          </div>
                        </div>
                      ))}
                    </section>
                  )}

                  {!savingsPage && <BillsSection s={p.summary} />}
                  {!savingsPage && <FinanceSection s={p.summary} />}
                  <SystemSection s={p.summary} />
                  <McsSection s={p.summary} />
                  {!savingsPage && <EnvironmentSection s={p.summary} />}
                  {!savingsPage && <AssumptionsSection s={p.summary} />}
                </section>
              );
            case "savings":
              return (
                <section key={pg.id} aria-labelledby={`page-${pg.id}`} className="flex flex-col gap-6 border-t pt-8" data-testid="page-savings">
                  <div className="flex flex-col gap-1">
                    <h2 id={`page-${pg.id}`} className="text-[22px] font-bold tracking-[-0.02em]">
                      {pg.title}
                    </h2>
                    {pg.intro && <p className="text-ink-3">{pg.intro}</p>}
                  </div>
                  {tiles.some((t) => t.label === "Yearly saving" || t.label === "Payback") && (
                    <div className="grid gap-3 sm:grid-cols-3">
                      {tiles
                        .filter((t) => t.label !== "System size")
                        .map((t) => (
                          <Tile key={t.label} {...t} />
                        ))}
                    </div>
                  )}
                  <BillsSection s={p.summary} />
                  <FinanceSection s={p.summary} />
                  <EnvironmentSection s={p.summary} />
                  <AssumptionsSection s={p.summary} />
                </section>
              );
            case "about":
              return (
                <div key={pg.id}>
                  {p.about && (p.about.text || p.about.facts.length > 0) && (
                    <section aria-labelledby="about-heading" className="flex flex-col gap-3 border-t pt-4">
                      <h2 id="about-heading" className="text-lg font-bold">
                        About {p.companyName}
                      </h2>
                      <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                        <div className="flex flex-col gap-3">
                          {p.logoUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.logoUrl} alt="" className="h-12 w-fit max-w-[200px] object-contain" />
                          )}
                          {p.about.text && <p className="whitespace-pre-line text-sm text-ink-2">{p.about.text}</p>}
                        </div>
                        <ul className="flex flex-col gap-1 text-sm text-ink-3">
                          {[...p.about.facts, ...p.about.contact].map((f) => (
                            <li key={f}>{f}</li>
                          ))}
                        </ul>
                      </div>
                    </section>
                  )}
                </div>
              );
            default:
              return <TemplatePage key={pg.id} page={pg} />;
          }
        })}

        {(p.terms || p.termsFile) && (
          <section aria-labelledby="terms-heading" className="flex flex-col gap-2 border-t pt-4 text-sm">
            <h2 id="terms-heading" className="font-semibold">
              Terms and conditions
            </h2>
            {p.termsFile && (
              <a href={p.termsFile.url} target="_blank" rel="noopener" className="inline-flex w-fit items-center gap-2 rounded-md border px-3 py-2 font-medium text-primary hover:bg-muted">
                Read the terms and conditions (PDF)
                <span className="sr-only">: {p.termsFile.name}, opens in a new tab</span>
              </a>
            )}
            {p.terms && (
              <details>
                <summary className="cursor-pointer text-ink-2">{p.termsFile ? "Summary of the terms" : "Show the terms"}</summary>
                <p className="mt-2 whitespace-pre-line text-ink-3">{p.terms}</p>
              </details>
            )}
          </section>
        )}
      </div>
    </article>
  );
}

/** The front cover in its style: overlay (text on the photo), plain, split (text beside the photo) or panel (photo above a colour panel). */
function Cover({ p, reference, accent }: { p: ProposalView; reference: string; accent: string | null }) {
  const c = p.cover!;
  const style = c.style ?? "overlay";
  const bg = accent ? { backgroundColor: accent } : undefined;
  const logo = (light: boolean) =>
    p.logoUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={p.logoUrl} alt={`${p.companyName} logo`} className={`h-12 max-w-[180px] rounded-md object-contain p-1.5 ${light ? "bg-white/95" : ""}`} />
    ) : (
      <span aria-hidden className={`grid size-11 place-items-center rounded-[10px] text-sm font-bold ${light ? "bg-white/15" : "bg-foreground text-white"}`}>
        {initials(p.companyName)}
      </span>
    );
  const top = (light: boolean) => (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-center gap-3">
        {logo(light)}
        <div>
          <p className="font-bold">{p.companyName}</p>
          {p.mcsNumber && <p className={`text-[13px] ${light ? "text-white/80" : "text-ink-3"}`}>MCS certified installer · {p.mcsNumber}</p>}
        </div>
      </div>
      <div className={`text-right text-[13px] ${light ? "text-white/80" : "text-ink-3"}`}>
        <p>Proposal {reference}</p>
        {p.validUntil && <p>Valid until {formatDate(p.validUntil, { day: "numeric", month: "long", year: "numeric" })}</p>}
      </div>
    </div>
  );
  const words = (light: boolean) => (
    <div className="flex max-w-2xl flex-col gap-2">
      <h2 className="text-[34px] leading-tight font-bold tracking-[-0.02em] max-md:text-[26px]" data-testid="cover-headline">
        {c.headline}
      </h2>
      {c.subheading && <p className={`text-lg ${light ? "text-white/90" : "text-ink-2"}`}>{c.subheading}</p>}
      <span aria-hidden className={`my-2 block h-0.5 w-40 ${light ? "bg-white/70" : ""}`} style={light ? undefined : { backgroundColor: accent ?? "var(--color-primary)" }} />
      <p className={`text-sm ${light ? "text-white/80" : "text-ink-3"}`}>Prepared for {p.contactName}</p>
    </div>
  );
  const photo = c.imageUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={c.imageUrl} alt="" className="h-full w-full object-cover" />
  ) : null;

  if (style === "plain")
    return (
      <header className="flex min-h-[320px] flex-col justify-between gap-10 border-b p-8 max-md:p-5" data-cover-style="plain">
        {top(false)}
        {words(false)}
      </header>
    );
  if (style === "split")
    return (
      <header className="grid min-h-[380px] border-b md:grid-cols-2" data-cover-style="split">
        <div className="flex flex-col justify-between gap-10 p-8 max-md:p-5">
          {top(false)}
          {words(false)}
        </div>
        <div className={`min-h-[220px] ${accent ? "" : "bg-primary"}`} style={bg}>
          {photo}
        </div>
      </header>
    );
  if (style === "panel")
    return (
      <header className="flex flex-col" data-cover-style="panel">
        <div className="flex flex-col gap-10 p-8 max-md:p-5">{top(false)}</div>
        {photo && <div className="h-[260px]">{photo}</div>}
        <div className={`p-8 text-white max-md:p-5 ${accent ? "" : "bg-primary"}`} style={bg}>
          {words(true)}
        </div>
      </header>
    );
  return (
    <header
      className={`relative isolate flex min-h-[380px] flex-col justify-between gap-10 overflow-hidden p-8 text-white max-md:min-h-[300px] max-md:p-5 ${c.imageUrl ? "bg-foreground" : accent ? "" : "bg-primary"}`}
      style={c.imageUrl ? undefined : bg}
      data-cover-style="overlay"
    >
      {c.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.imageUrl} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover" />
      )}
      <div
        aria-hidden
        className={`absolute inset-0 -z-10 ${c.imageUrl ? (accent ? "opacity-80" : "bg-gradient-to-t from-black/80 via-black/35 to-black/20") : "bg-gradient-to-br from-black/0 to-black/25"}`}
        style={c.imageUrl && accent ? { background: `linear-gradient(to top, ${accent}F2, ${accent}66 55%, rgba(0,0,0,0.15))` } : undefined}
      />
      {top(true)}
      {words(true)}
    </header>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <span className="text-[15px] tracking-[1px] text-amber-500" role="img" aria-label={`${n} out of 5 stars`}>
      {"★".repeat(n)}
      <span className="text-ink-3 opacity-30">{"★".repeat(5 - n)}</span>
    </span>
  );
}

/** Reviews, featured work, accreditations or a custom page from the template. */
function TemplatePage({ page }: { page: ProposalPageView }) {
  const id = `page-${page.id}`;
  if (page.type === "letter") return <LetterPage page={page} />;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 border-t pt-8" data-testid={`page-${page.type}`}>
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-[22px] font-bold tracking-[-0.02em]">
          {page.title}
        </h2>
        {page.type !== "text" && page.intro && <p className="text-ink-3">{page.intro}</p>}
      </div>
      {page.type === "text" && page.intro && <p className="max-w-3xl whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{page.intro}</p>}
      {page.type === "image" && page.images && (
        <ul className={`grid gap-4 ${page.images.length === 1 ? "" : "sm:grid-cols-2"}`}>
          {page.images.map((im, i) => (
            <li key={i}>
              <figure className="flex flex-col gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={im.url} alt={im.caption ?? ""} className="max-h-[520px] w-full rounded-[12px] bg-muted object-cover" />
                {im.caption && <figcaption className="text-sm text-ink-3">{im.caption}</figcaption>}
              </figure>
            </li>
          ))}
        </ul>
      )}
      {page.type === "reviews" && (
        <>
          <ul className="grid gap-4 md:grid-cols-2">
            {page.reviews.map((r, i) => (
              <li key={i} className="flex flex-col gap-3 rounded-[12px] bg-surface-subtle p-5">
                {r.rating && <Stars n={r.rating} />}
                <blockquote className="text-[15px] leading-relaxed whitespace-pre-line">“{r.text}”</blockquote>
                <p className="mt-auto text-sm font-semibold">
                  {r.name}
                  {r.location && <span className="font-normal text-ink-3"> · {r.location}</span>}
                </p>
              </li>
            ))}
          </ul>
          {page.link && (
            <a href={page.link} target="_blank" rel="noopener" className="w-fit text-sm font-semibold text-primary underline">
              Read more reviews<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </>
      )}
      {page.type === "featured_work" && (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {page.work.map((w, i) => (
            <li key={i} className="flex flex-col overflow-hidden rounded-[12px] border">
              {w.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={w.photoUrl} alt={w.title} className="aspect-[4/3] w-full bg-muted object-cover" />
              ) : (
                <span aria-hidden className="aspect-[4/3] w-full bg-muted" />
              )}
              <div className="flex flex-col gap-1 p-4">
                <p className="font-semibold">{w.title}</p>
                {w.description && <p className="text-sm text-ink-3">{w.description}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {page.type === "accreditations" && (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {page.accreditations.map((a, i) => (
            <li key={i} className="flex flex-col items-center gap-2 rounded-[12px] border p-4 text-center">
              {a.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.logoUrl} alt={`${a.name} logo`} className="h-16 w-full object-contain" />
              ) : (
                <span aria-hidden className="grid h-16 place-items-center text-2xl font-bold text-ink-3">
                  {initials(a.name)}
                </span>
              )}
              <p className="text-sm font-semibold">{a.name}</p>
              {a.number && <p className="text-xs text-ink-3">{a.number}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The cover letter: the greeting and text, signed beside it. */
function LetterPage({ page }: { page: ProposalPageView }) {
  const id = `page-${page.id}`;
  return (
    <section aria-labelledby={id} className="grid gap-8 rounded-[12px] border border-l-4 p-8 max-md:p-5 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]" style={{ borderLeftColor: "var(--accent-brand, var(--color-primary))" }} data-testid="page-letter">
      <div className="flex flex-col gap-4">
        <h2 id={id} className="text-[22px] font-bold tracking-[-0.01em]">
          {page.title}
        </h2>
        {page.body && <p className="whitespace-pre-line text-[16px] leading-relaxed text-ink-2">{page.body}</p>}
      </div>
      {page.signature && (
        <div className="flex flex-col justify-start gap-1 md:pt-2">
          <p aria-hidden className="text-[40px] leading-none text-foreground" style={{ fontFamily: '"Segoe Script", "Brush Script MT", "Snell Roundhand", cursive' }}>
            {page.signature.name}
          </p>
          <span aria-hidden className="my-2 block h-0.5 w-full max-w-72" style={{ backgroundColor: "var(--accent-brand, var(--color-primary))" }} />
          <p className="font-semibold">{page.signature.name}</p>
          {page.signature.role && <p className="text-sm text-ink-3">{page.signature.role}</p>}
        </div>
      )}
    </section>
  );
}
