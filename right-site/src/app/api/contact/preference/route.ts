import { handleContactRequest } from "@/lib/contact/intake";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleContactRequest(request, "set_contact_preference");
}
