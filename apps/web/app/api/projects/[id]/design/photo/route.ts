import { z } from "zod";
import { asUser } from "@/lib/auth";
import { sitePhotoJpeg } from "@/lib/sunlight";

/** Google's aerial photo of the site, as stored with the sunlight map (staff who can see the project only). */
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success)
    return new Response("Not found", { status: 404 });
  const jpeg = await asUser((tx) => sitePhotoJpeg(tx, id));
  if (!jpeg) return new Response("No photo", { status: 404 });
  return new Response(new Uint8Array(jpeg), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
