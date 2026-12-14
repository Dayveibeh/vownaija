import { WorkspaceActivityRead } from "../../components/WorkspaceActivityRead";
import { requireUserRole } from "@/lib/accounts";
import { listAccountBookings } from "@/lib/quotes";
import { CommerceList } from "../../components/CommerceList";
export const dynamic = "force-dynamic";
export default async function CustomerBookingsPage() {
  const p = await requireUserRole("couple");
  const through = new Date().toISOString();
  const bookings = await listAccountBookings(p.clerkUserId, "couple");
  return (
    <>
      <WorkspaceActivityRead section="bookings" through={through} />
      <CommerceList role="couple" kind="bookings" bookings={bookings} />
    </>
  );
}
