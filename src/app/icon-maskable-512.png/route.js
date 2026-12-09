import { ICON_MASKABLE_512_PNG_BASE64 } from "@/lib/iconData";

export const dynamic = "force-static";

export function GET() {
  return new Response(Buffer.from(ICON_MASKABLE_512_PNG_BASE64, "base64"), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
