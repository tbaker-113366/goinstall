"use client";

import type { ProposalTemplate } from "@goinstall/core";
import { Palette } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { TemplateEditor } from "@/app/(console)/settings/proposal/template-editor";
import { Button } from "@/components/ui/button";

/**
 * A draft's layout: cover style, colour and sections for this customer,
 * starting from the company's template. Saved layouts go out with the
 * proposal; "Use the company template" goes back.
 */
export function LayoutCustomiser({
  proposalId,
  template,
  urls,
  customised,
  brandColour,
  signer,
}: {
  proposalId: string;
  template: ProposalTemplate;
  urls: Record<string, string>;
  customised: boolean;
  brandColour: string | null;
  signer: { name: string; role: string | null };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <section aria-labelledby="layout-h" className="flex flex-col gap-4 rounded-[14px] border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="layout-h" className="flex items-center gap-2 text-base font-bold">
            <Palette className="size-5 text-ink-3" aria-hidden /> Layout
          </h2>
          <p className="text-sm text-ink-3">
            {customised ? "Customised for this customer." : "From the company template (Settings › Proposal template)."} Cover style, colour and sections such as a cover letter, testimonials, images and savings.
          </p>
        </div>
        <Button
          type="button"
          variant={open ? "ghost" : "outline"}
          aria-expanded={open}
          onClick={() => {
            setOpen((o) => !o);
            setNote(null);
          }}
        >
          {open ? "Close" : "Customise layout"}
        </Button>
      </div>
      {note && (
        <p role="status" className="text-sm font-semibold text-success-text">
          {note}
        </p>
      )}
      {open && (
        <TemplateEditor
          key={JSON.stringify(template)}
          initial={template}
          urls={urls}
          brandColour={brandColour}
          mode={{ kind: "proposal", proposalId, customised, signer }}
          onSaved={(kind, message) => {
            // Back on the company template: close the editor and say so here.
            if (kind === "reset") {
              setOpen(false);
              setNote(message ?? null);
            } else setNote(null);
            router.refresh();
          }}
        />
      )}
    </section>
  );
}
