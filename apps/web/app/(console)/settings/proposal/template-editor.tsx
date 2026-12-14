"use client";

import {
  blankTemplatePage,
  COVER_STYLE_LABELS,
  COVER_STYLES,
  REPEATABLE_PAGE_TYPES,
  TEMPLATE_LIMITS,
  TEMPLATE_PAGE_LABELS,
  type CoverStyle,
  type ProposalTemplate,
  type TemplatePage,
  type TemplatePageType,
} from "@goinstall/core";
import { ArrowDown, ArrowUp, Check, ImagePlus, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { FormMessage, type FormState } from "@/components/forms";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { resetProposalLayoutAction, saveProposalLayoutAction, saveProposalTemplateAction, uploadTemplateImageAction } from "@/lib/actions/proposal-template";
import { cn } from "@/lib/utils";

/** Pick an image: uploaded straight away, shown as a preview, removable. */
function ImagePicker({ label, fileId, url, onChange, wide }: { label: string; fileId: string | null; url: string | null; onChange: (id: string | null, url: string | null) => void; wide?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-ink-2">{label}</span>
      <div className="flex items-center gap-3">
        <div className={cn("grid place-items-center overflow-hidden rounded-md border bg-surface-subtle", wide ? "h-24 w-40" : "h-16 w-16")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {fileId && url ? <img src={url} alt={`${label}: chosen image`} className={cn("h-full w-full", wide ? "object-cover" : "object-contain")} /> : <ImagePlus className="size-5 text-ink-3" aria-hidden />}
        </div>
        <div className="flex flex-col gap-1">
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png"
            aria-label={label}
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const fd = new FormData();
              fd.set("image", f);
              start(async () => {
                const r = await uploadTemplateImageAction(fd);
                if (r.error) setError(r.error);
                else {
                  setError(null);
                  onChange(r.fileId!, r.url ?? null);
                }
                if (input.current) input.current.value = "";
              });
            }}
          />
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => input.current?.click()}>
            {pending ? "Uploading…" : fileId ? "Change image" : "Choose image"}
          </Button>
          {fileId && (
            <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null, null)}>
              Remove
            </Button>
          )}
          {error && <span className="text-xs text-red-700">{error}</span>}
        </div>
      </div>
    </div>
  );
}

/** Sections that can be added, in menu order, with a line on what each is. */
const ADDABLE: { type: TemplatePageType; hint: string }[] = [
  { type: "letter", hint: "A personal note, signed" },
  { type: "about", hint: "Why us: from Company details" },
  { type: "reviews", hint: "What customers said" },
  { type: "featured_work", hint: "Photos of past installs" },
  { type: "accreditations", hint: "MCS, NICEIC, TrustMark…" },
  { type: "savings", hint: "Bills, 20-year figures and carbon (solar)" },
  { type: "text", hint: "Any heading and text" },
  { type: "image", hint: "Upload photos with captions" },
];

const SWATCHES = ["#1C1917", "#1D4ED8", "#B45309", "#1F5F4A", "#0F766E", "#7C3AED"];

/** A little picture of each cover style, like the style menu in the designs. */
function StylePreview({ style, colour }: { style: CoverStyle; colour: string }) {
  const lines = (light: boolean) => (
    <span className="flex flex-col gap-1">
      <span className={cn("block h-1 w-12 rounded-full", light ? "bg-white" : "bg-ink-2")} />
      <span className={cn("block h-1 w-8 rounded-full", light ? "bg-white/80" : "bg-ink-3")} />
      <span className={cn("mt-2 block h-1 w-6 rounded-full", light ? "bg-white/70" : "bg-ink-3")} />
    </span>
  );
  return (
    <span aria-hidden className="flex h-16 w-full overflow-hidden rounded-md border bg-white">
      {style === "overlay" && (
        <span className="flex flex-1 items-center p-2.5" style={{ backgroundColor: colour }}>
          {lines(true)}
        </span>
      )}
      {style === "plain" && <span className="flex flex-1 items-center p-2.5">{lines(false)}</span>}
      {style === "split" && (
        <>
          <span className="flex flex-1 items-center p-2.5">{lines(false)}</span>
          <span className="w-1/3" style={{ backgroundColor: colour, opacity: 0.35 }} />
        </>
      )}
      {style === "panel" && (
        <span className="flex flex-1 flex-col">
          <span className="flex flex-1 items-center p-2.5">{lines(false)}</span>
          <span className="h-5" style={{ backgroundColor: colour, opacity: 0.35 }} />
        </span>
      )}
    </span>
  );
}

export type TemplateEditorMode = { kind: "company" } | { kind: "proposal"; proposalId: string; customised: boolean; signer: { name: string; role: string | null } };

/**
 * The cover and the pages around the quote: the company's template in
 * Settings › Proposal, or one draft proposal's own layout. Changes are kept
 * on screen until Save; images upload as soon as they're chosen.
 */
export function TemplateEditor({
  initial,
  urls: initialUrls,
  mode = { kind: "company" },
  brandColour,
  onSaved,
}: {
  initial: ProposalTemplate;
  urls: Record<string, string>;
  mode?: TemplateEditorMode;
  /** The company's brand colour, the cover's colour unless another is picked. */
  brandColour?: string | null;
  /** After a save or (proposal mode) going back to the company template. */
  onSaved?: (kind: "save" | "reset", message: string | undefined) => void;
}) {
  const [t, setT] = useState<ProposalTemplate>(initial);
  const [urls, setUrls] = useState<Record<string, string>>(initialUrls);
  const [open, setOpen] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});
  const [adding, setAdding] = useState("");
  const url = (id: string | null) => (id ? (urls[id] ?? null) : null);
  const remember = (id: string | null, u: string | null) => id && u && setUrls((m) => ({ ...m, [id]: u }));
  const setPage = (id: string, patch: Partial<TemplatePage>) => setT((x) => ({ ...x, pages: x.pages.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const setCover = (patch: Partial<ProposalTemplate["cover"]>) => setT((x) => ({ ...x, cover: { ...x.cover, ...patch } }));
  const move = (i: number, d: -1 | 1) =>
    setT((x) => {
      const j = i + d;
      if (j < 0 || j >= x.pages.length) return x;
      const pages = [...x.pages];
      [pages[i], pages[j]] = [pages[j]!, pages[i]!];
      return { ...x, pages };
    });
  const brand = brandColour && /^#[0-9a-f]{6}$/i.test(brandColour) ? brandColour.toUpperCase() : "#0B7A62";
  const colour = t.cover.colour ?? brand;
  const canAdd = (type: TemplatePageType) => REPEATABLE_PAGE_TYPES.includes(type) || !t.pages.some((p) => p.type === type);
  const addSection = (type: TemplatePageType) => {
    if (!type || !canAdd(type) || t.pages.length >= TEMPLATE_LIMITS.pages) return;
    const id = REPEATABLE_PAGE_TYPES.includes(type) ? `${type}-${Date.now().toString(36)}` : type;
    const existing = t.pages.find((p) => p.type === type && !p.enabled);
    const pg: TemplatePage = {
      ...blankTemplatePage(type, id),
      ...(type === "text" ? { title: "New section", intro: "" } : {}),
      ...(type === "letter" ? { intro: "", signature: mode.kind === "proposal" ? mode.signer : null } : {}),
    };
    setT((x) => {
      // A switched-off section comes back on rather than being added twice.
      if (existing) return { ...x, pages: x.pages.map((p) => (p.id === existing.id ? { ...p, enabled: true } : p)) };
      // A cover letter goes first; everything else at the end.
      return { ...x, pages: type === "letter" ? [pg, ...x.pages] : [...x.pages, pg] };
    });
    setOpen(existing?.id ?? pg.id);
    setAdding("");
  };
  const save = () =>
    start(async () => {
      const r = mode.kind === "proposal" ? await saveProposalLayoutAction(mode.proposalId, t) : await saveProposalTemplateAction(t);
      setState(r);
      if (!r.error) onSaved?.("save", r.message);
    });

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="cover-h" className="flex flex-col gap-4 rounded-[14px] border bg-card p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="cover-h" className="text-base font-bold">
            Front cover
          </h2>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={t.cover.enabled} onChange={(e) => setCover({ enabled: e.target.checked })} className="size-4 accent-primary" />
            Show a front cover
          </label>
        </div>
        {t.cover.enabled && (
          <>
            <fieldset>
              <legend className="mb-2 text-[13px] font-medium text-ink-2">Cover style</legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {COVER_STYLES.map((st) => (
                  <label key={st} className={cn("flex cursor-pointer flex-col gap-1.5 rounded-[10px] border-2 p-2 hover:bg-muted", t.cover.style === st ? "border-primary bg-surface-subtle" : "border-transparent")}>
                    <input type="radio" name="cover-style" value={st} checked={t.cover.style === st} onChange={() => setCover({ style: st })} className="sr-only" />
                    <StylePreview style={st} colour={colour} />
                    <span className="text-sm font-semibold">{COVER_STYLE_LABELS[st]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-[13px] font-medium text-ink-2">Colour</legend>
              <div className="flex flex-wrap items-center gap-2">
                {[brand, ...SWATCHES.filter((c) => c !== brand)].map((c, i) => {
                  const on = (t.cover.colour ?? brand) === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={on}
                      aria-label={i === 0 ? `Brand colour ${c}` : `Colour ${c}`}
                      onClick={() => setCover({ colour: i === 0 ? null : c })}
                      className={cn("grid size-9 place-items-center rounded-full ring-offset-2", on && "ring-2 ring-primary")}
                      style={{ backgroundColor: c }}
                    >
                      {on && <Check className="size-4 text-white" aria-hidden />}
                    </button>
                  );
                })}
                <label className="ml-1 flex items-center gap-2 text-sm text-ink-2">
                  Other
                  <input type="color" value={colour.toLowerCase()} onChange={(e) => setCover({ colour: e.target.value.toUpperCase() })} className="h-9 w-12 cursor-pointer rounded border" aria-label="Pick another colour" />
                </label>
              </div>
            </fieldset>
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
              <div className="flex flex-col gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="cover-headline">Headline</Label>
                  <Input id="cover-headline" value={t.cover.headline ?? ""} maxLength={TEMPLATE_LIMITS.short} placeholder="The proposal's title" onChange={(e) => setCover({ headline: e.target.value || null })} aria-describedby="cover-headline-hint" />
                  <p id="cover-headline-hint" className="text-xs text-ink-3">
                    Leave blank to use the proposal&apos;s title. {"{first_name}"}, {"{name}"} and {"{address}"} are filled in, e.g. “Your solar proposal, {"{first_name}"}”.
                  </p>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="cover-sub">Subheading (optional)</Label>
                  <Input id="cover-sub" value={t.cover.subheading ?? ""} maxLength={300} placeholder="e.g. Clean energy for your home, fitted by local engineers" onChange={(e) => setCover({ subheading: e.target.value || null })} />
                </div>
              </div>
              <ImagePicker
                label="Cover photo"
                wide
                fileId={t.cover.imageFileId}
                url={url(t.cover.imageFileId)}
                onChange={(id, u) => {
                  remember(id, u);
                  setCover({ imageFileId: id });
                }}
              />
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="pages-h" className="flex flex-col gap-3 rounded-[14px] border bg-card p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="pages-h" className="text-base font-bold">
              Sections
            </h2>
            <p className="text-sm text-ink-3">In the order the customer reads them. Sections with nothing in them are left out.</p>
          </div>
          <label className="flex flex-col gap-1 text-[13px] font-medium text-ink-2">
            Add a section
            <Select value={adding} onChange={(e) => addSection(e.target.value as TemplatePageType)} className="h-9 w-64" disabled={t.pages.length >= TEMPLATE_LIMITS.pages}>
              <option value="">Choose…</option>
              {ADDABLE.map((a) => (
                <option key={a.type} value={a.type} disabled={!canAdd(a.type) && !t.pages.some((p) => p.type === a.type && !p.enabled)}>
                  {TEMPLATE_PAGE_LABELS[a.type]} · {a.hint}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <ol className="flex flex-col gap-2" aria-label="Proposal sections">
          {t.pages.map((p, i) => {
            const name = p.type === "quote" ? "Your quote" : p.type === "letter" ? "Cover letter" : (p.title ?? TEMPLATE_PAGE_LABELS[p.type]);
            const isOpen = open === p.id;
            return (
              <li key={p.id} className={cn("rounded-[10px] border", isOpen && "border-primary")} data-testid="template-page">
                <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="w-6 text-sm text-ink-3">{i + 1}.</span>
                  {p.type === "quote" ? (
                    <span className="flex-1 font-semibold">
                      Your quote <span className="text-xs font-normal text-ink-3">(the price and system: always included)</span>
                    </span>
                  ) : (
                    <button type="button" className="flex-1 text-left font-semibold hover:text-primary" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : p.id)}>
                      {name}
                      <span className="ml-2 text-xs font-normal text-ink-3">{TEMPLATE_PAGE_LABELS[p.type] !== name ? TEMPLATE_PAGE_LABELS[p.type] : ""}</span>
                    </button>
                  )}
                  {p.type !== "quote" && (
                    <label className="flex items-center gap-1.5 text-sm">
                      <input type="checkbox" checked={p.enabled} onChange={(e) => setPage(p.id, { enabled: e.target.checked })} className="size-4 accent-primary" aria-label={`Show ${name}`} />
                      Show
                    </label>
                  )}
                  <Button type="button" size="icon" variant="ghost" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp className="size-4" />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" aria-label={`Move ${name} down`} disabled={i === t.pages.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown className="size-4" />
                  </Button>
                  {p.type !== "quote" && (
                    <Button type="button" size="icon" variant="ghost" aria-label={`Delete ${name}`} onClick={() => setT((x) => ({ ...x, pages: x.pages.filter((q) => q.id !== p.id) }))}>
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
                {isOpen && p.type !== "quote" && (
                  <div className="flex flex-col gap-4 border-t px-4 py-4">
                    {p.type === "letter" ? (
                      <LetterEditor page={p} set={(patch) => setPage(p.id, patch)} />
                    ) : (
                      <div className="grid gap-1.5 sm:max-w-md">
                        <Label htmlFor={`${p.id}-title`}>Heading</Label>
                        <Input id={`${p.id}-title`} value={p.title ?? ""} placeholder={TEMPLATE_PAGE_LABELS[p.type]} maxLength={TEMPLATE_LIMITS.short} onChange={(e) => setPage(p.id, { title: e.target.value || null })} />
                      </div>
                    )}
                    {p.type === "about" && (
                      <p className="text-sm text-ink-3">
                        The text, your logo and accreditation numbers come from{" "}
                        <Link href="/settings/company" className="font-semibold text-primary underline">
                          Company details
                        </Link>
                        .
                      </p>
                    )}
                    {p.type === "savings" && (
                      <>
                        <div className="grid gap-1.5 sm:max-w-md">
                          <Label htmlFor={`${p.id}-intro`}>Line under the heading (optional)</Label>
                          <Input id={`${p.id}-intro`} value={p.intro ?? ""} maxLength={300} placeholder="e.g. What the system saves you, year by year" onChange={(e) => setPage(p.id, { intro: e.target.value || null })} />
                        </div>
                        <p className="text-sm text-ink-3">The yearly saving, payback, bills before and after, the 20-year figures and carbon saved, from the solar design and the customer&apos;s tariff. Left out when there are no savings figures (e.g. EV only).</p>
                      </>
                    )}
                    {p.type === "text" && (
                      <div className="grid gap-1.5">
                        <Label htmlFor={`${p.id}-body`}>Text</Label>
                        <Textarea id={`${p.id}-body`} rows={6} maxLength={TEMPLATE_LIMITS.text} value={p.intro ?? ""} onChange={(e) => setPage(p.id, { intro: e.target.value })} placeholder="e.g. Our workmanship guarantee, how the install day works, aftercare." />
                      </div>
                    )}
                    {p.type === "reviews" && <ReviewsEditor page={p} set={(patch) => setPage(p.id, patch)} />}
                    {p.type === "image" && (
                      <ItemsEditor
                        label="image"
                        items={p.images}
                        max={TEMPLATE_LIMITS.images}
                        onAdd={() => undefined}
                        addButton={
                          <ImageAdder
                            disabled={p.images.length >= TEMPLATE_LIMITS.images}
                            label={`Add an image to ${name}`}
                            onAdded={(id, u) => {
                              remember(id, u);
                              setPage(p.id, { images: [...p.images, { fileId: id, caption: null }] });
                            }}
                          />
                        }
                        onRemove={(k) => setPage(p.id, { images: p.images.filter((_, j) => j !== k) })}
                        render={(im, k) => (
                          <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {url(im.fileId) ? <img src={url(im.fileId)!} alt={`Image ${k + 1}`} className="h-24 w-40 rounded-md object-cover" /> : <span className="h-24 w-40 rounded-md bg-muted" />}
                            <Input aria-label={`Image ${k + 1} caption`} placeholder="Caption (optional)" value={im.caption ?? ""} maxLength={300} onChange={(e) => setPage(p.id, { images: p.images.map((x, j) => (j === k ? { ...x, caption: e.target.value || null } : x)) })} />
                          </div>
                        )}
                      />
                    )}
                    {p.type === "featured_work" && (
                      <ItemsEditor
                        label="project"
                        items={p.work}
                        max={TEMPLATE_LIMITS.work}
                        onAdd={() => setPage(p.id, { work: [...p.work, { title: "", description: null, photoFileId: null }] })}
                        onRemove={(k) => setPage(p.id, { work: p.work.filter((_, j) => j !== k) })}
                        render={(w, k) => (
                          <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
                            <ImagePicker label={`Project ${k + 1} photo`} wide fileId={w.photoFileId} url={url(w.photoFileId)} onChange={(id, u) => { remember(id, u); setPage(p.id, { work: p.work.map((x, j) => (j === k ? { ...x, photoFileId: id } : x)) }); }} />
                            <div className="flex flex-col gap-2">
                              <Input aria-label={`Project ${k + 1} title`} placeholder="e.g. 16-panel install, Clifton" value={w.title} maxLength={TEMPLATE_LIMITS.short} onChange={(e) => setPage(p.id, { work: p.work.map((x, j) => (j === k ? { ...x, title: e.target.value } : x)) })} />
                              <Textarea aria-label={`Project ${k + 1} description`} rows={2} maxLength={500} placeholder="A line about the job (optional)" value={w.description ?? ""} onChange={(e) => setPage(p.id, { work: p.work.map((x, j) => (j === k ? { ...x, description: e.target.value || null } : x)) })} />
                            </div>
                          </div>
                        )}
                      />
                    )}
                    {p.type === "accreditations" && (
                      <ItemsEditor
                        label="accreditation"
                        items={p.accreditations}
                        max={TEMPLATE_LIMITS.accreditations}
                        onAdd={() => setPage(p.id, { accreditations: [...p.accreditations, { name: "", number: null, logoFileId: null }] })}
                        onRemove={(k) => setPage(p.id, { accreditations: p.accreditations.filter((_, j) => j !== k) })}
                        render={(a, k) => (
                          <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] sm:items-end">
                            <ImagePicker label={`Accreditation ${k + 1} logo`} fileId={a.logoFileId} url={url(a.logoFileId)} onChange={(id, u) => { remember(id, u); setPage(p.id, { accreditations: p.accreditations.map((x, j) => (j === k ? { ...x, logoFileId: id } : x)) }); }} />
                            <Input aria-label={`Accreditation ${k + 1} name`} placeholder="e.g. MCS, NICEIC, TrustMark" value={a.name} maxLength={TEMPLATE_LIMITS.short} onChange={(e) => setPage(p.id, { accreditations: p.accreditations.map((x, j) => (j === k ? { ...x, name: e.target.value } : x)) })} />
                            <Input aria-label={`Accreditation ${k + 1} number`} placeholder="Membership number (optional)" value={a.number ?? ""} maxLength={60} onChange={(e) => setPage(p.id, { accreditations: p.accreditations.map((x, j) => (j === k ? { ...x, number: e.target.value || null } : x)) })} />
                          </div>
                        )}
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={pending} onClick={save}>
          {pending ? "Saving…" : mode.kind === "proposal" ? "Save layout" : "Save proposal template"}
        </Button>
        {mode.kind === "company" ? (
          <Link href="/settings/proposal/preview" target="_blank" className={buttonVariants({ variant: "outline" })}>
            Preview (saved version)
          </Link>
        ) : (
          mode.customised && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await resetProposalLayoutAction(mode.proposalId);
                  setState(r);
                  if (!r.error) onSaved?.("reset", r.message);
                })
              }
            >
              Use the company template
            </Button>
          )
        )}
      </div>
      <FormMessage state={state} />
    </div>
  );
}

/** Upload an image straight into a list (images section). */
function ImageAdder({ label, disabled, onAdded }: { label: string; disabled: boolean; onAdded: (id: string, url: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png"
        aria-label={label}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const fd = new FormData();
          fd.set("image", f);
          start(async () => {
            const r = await uploadTemplateImageAction(fd);
            if (r.error) setError(r.error);
            else {
              setError(null);
              onAdded(r.fileId!, r.url ?? null);
            }
            if (input.current) input.current.value = "";
          });
        }}
      />
      <Button type="button" size="sm" variant="outline" disabled={disabled || pending} onClick={() => input.current?.click()}>
        <ImagePlus className="size-4" aria-hidden /> {pending ? "Uploading…" : "Upload an image"}
      </Button>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </div>
  );
}

function LetterEditor({ page, set }: { page: TemplatePage; set: (patch: Partial<TemplatePage>) => void }) {
  const sig = page.signature ?? { name: "", role: null };
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-1.5 sm:max-w-md">
        <Label htmlFor={`${page.id}-greeting`}>Greeting</Label>
        <Input id={`${page.id}-greeting`} value={page.title ?? ""} placeholder="Dear {first_name}," maxLength={TEMPLATE_LIMITS.short} onChange={(e) => set({ title: e.target.value || null })} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${page.id}-letter`}>Letter</Label>
        <Textarea
          id={`${page.id}-letter`}
          rows={6}
          maxLength={TEMPLATE_LIMITS.text}
          value={page.intro ?? ""}
          onChange={(e) => set({ intro: e.target.value })}
          placeholder="e.g. Lovely to meet you on Tuesday. We are pleased to present this proposal for the installation of solar PV and battery storage at your home."
          aria-describedby={`${page.id}-letter-hint`}
        />
        <p id={`${page.id}-letter-hint`} className="text-xs text-ink-3">
          {"{first_name}"}, {"{name}"} and {"{address}"} are filled in for each customer.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${page.id}-sig-name`}>Signed by</Label>
          <Input id={`${page.id}-sig-name`} value={sig.name} maxLength={TEMPLATE_LIMITS.short} placeholder="e.g. David Clarke" onChange={(e) => set({ signature: { ...sig, name: e.target.value } })} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${page.id}-sig-role`}>Role (optional)</Label>
          <Input id={`${page.id}-sig-role`} value={sig.role ?? ""} maxLength={TEMPLATE_LIMITS.short} placeholder="e.g. Director, Eco Installations Ltd" onChange={(e) => set({ signature: { ...sig, role: e.target.value || null } })} />
        </div>
      </div>
    </div>
  );
}

function ItemsEditor<T>({ label, items, max, onAdd, onRemove, render, addButton }: { label: string; items: T[]; max: number; onAdd: () => void; onRemove: (i: number) => void; render: (item: T, i: number) => React.ReactNode; addButton?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      {items.length === 0 && <p className="text-sm text-ink-3">None yet.</p>}
      {items.map((it, i) => (
        <div key={i} className="relative rounded-md border p-3 pr-10">
          {render(it, i)}
          <Button type="button" size="icon" variant="ghost" className="absolute top-1 right-1" aria-label={`Remove ${label} ${i + 1}`} onClick={() => onRemove(i)}>
            <X className="size-4" />
          </Button>
        </div>
      ))}
      <div>
        {addButton ?? (
          <Button type="button" size="sm" variant="outline" disabled={items.length >= max} onClick={onAdd}>
            <Plus className="size-4" aria-hidden /> Add {label}
          </Button>
        )}
      </div>
    </div>
  );
}

function ReviewsEditor({ page, set }: { page: TemplatePage; set: (patch: Partial<TemplatePage>) => void }) {
  const upd = (k: number, patch: Partial<TemplatePage["reviews"][number]>) => set({ reviews: page.reviews.map((r, j) => (j === k ? { ...r, ...patch } : r)) });
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${page.id}-intro`}>Line under the heading (optional)</Label>
          <Input id={`${page.id}-intro`} value={page.intro ?? ""} maxLength={300} placeholder="e.g. Rated 4.9 on Google" onChange={(e) => set({ intro: e.target.value || null })} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${page.id}-link`}>Link to all your reviews (optional)</Label>
          <Input id={`${page.id}-link`} type="url" value={page.link ?? ""} maxLength={500} placeholder="https://…" onChange={(e) => set({ link: e.target.value || null })} />
        </div>
      </div>
      <ItemsEditor
        label="testimonial"
        items={page.reviews}
        max={TEMPLATE_LIMITS.reviews}
        onAdd={() => set({ reviews: [...page.reviews, { name: "", location: null, rating: 5, text: "" }] })}
        onRemove={(k) => set({ reviews: page.reviews.filter((_, j) => j !== k) })}
        render={(r, k) => (
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <Input aria-label={`Testimonial ${k + 1} name`} placeholder="Customer name" value={r.name} maxLength={TEMPLATE_LIMITS.short} onChange={(e) => upd(k, { name: e.target.value })} />
            <Input aria-label={`Testimonial ${k + 1} location`} placeholder="Town (optional)" value={r.location ?? ""} maxLength={TEMPLATE_LIMITS.short} onChange={(e) => upd(k, { location: e.target.value || null })} />
            <Select aria-label={`Testimonial ${k + 1} stars`} value={r.rating ?? ""} onChange={(e) => upd(k, { rating: e.target.value ? Number(e.target.value) : null })} className="w-auto">
              <option value="">No stars</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} star{n === 1 ? "" : "s"}
                </option>
              ))}
            </Select>
            <Textarea aria-label={`Testimonial ${k + 1} text`} className="sm:col-span-3" rows={2} maxLength={1000} placeholder="What they said" value={r.text} onChange={(e) => upd(k, { text: e.target.value })} />
          </div>
        )}
      />
    </div>
  );
}
