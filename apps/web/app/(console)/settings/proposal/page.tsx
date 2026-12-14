import { normaliseTemplate, templateFileIds } from "@goinstall/core";
import { asUser } from "@/lib/auth";
import { signedUrls } from "@/lib/files";
import { TemplateEditor } from "./template-editor";

export const metadata = { title: "Proposal template" };

/** Settings › Proposal: the front cover and pages every proposal is built from. */
export default async function ProposalTemplatePage() {
  const { template, brand, files } = await asUser(
    async (tx, s) => {
      const c = await tx.selectFrom("companies").select(["proposal_template", "brand_primary_colour"]).where("id", "=", s.companyId).executeTakeFirstOrThrow();
      const template = normaliseTemplate(c.proposal_template);
      const ids = templateFileIds(template);
      return { template, brand: c.brand_primary_colour, files: ids.length ? await tx.selectFrom("files").select(["id", "path"]).where("id", "in", ids).execute() : [] };
    },
    ["admin"],
  );
  const signed = await signedUrls(files.map((f) => f.path), 3600);
  const urls = Object.fromEntries(files.flatMap((f) => (signed.get(f.path) ? [[f.id, signed.get(f.path)!]] : [])));
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div>
        <h2 className="text-lg font-bold">Proposal template</h2>
        <p className="text-sm text-ink-3">A front cover and sections like a cover letter, testimonials, featured work, images and savings, around the quote. Every new proposal starts from this; each draft can be customised before it's sent.</p>
      </div>
      <TemplateEditor initial={template} urls={urls} brandColour={brand} />
    </div>
  );
}
