import { z } from "zod";
import { customerApiIdentity } from "@/lib/customer-api-auth";
import { rejectCrossOriginWrite } from "@/lib/vendor-api-auth";
import {
  getWorkspaceActivity,
  markWorkspaceActivityRead,
} from "@/lib/workspace-activity";

export async function GET() {
  const identity = await customerApiIdentity();
  if (identity instanceof Response) return identity;
  return Response.json(
    { counts: await getWorkspaceActivity(identity) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
const schema = z.object({
  section: z.enum(["quotes", "bookings", "payments"]),
  through: z.iso.datetime(),
  id: z.string().trim().min(1).max(200).optional(),
});
export async function PATCH(request: Request) {
  const identity = await customerApiIdentity();
  if (identity instanceof Response) return identity;
  const rejected = rejectCrossOriginWrite(request);
  if (rejected) return rejected;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || Date.parse(parsed.data.through) > Date.now())
    return Response.json(
      { message: "Invalid activity update." },
      { status: 400 },
    );
  await markWorkspaceActivityRead(
    identity,
    parsed.data.section,
    parsed.data.through,
    parsed.data.id,
  );
  return Response.json(
    { ok: true, counts: await getWorkspaceActivity(identity) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
