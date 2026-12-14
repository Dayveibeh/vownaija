import { WorkspaceActivityRead } from "../../components/WorkspaceActivityRead";
import { requireUserRole } from "@/lib/accounts";
import { listAccountPayments } from "@/lib/payments";
import { PaymentList } from "../../components/PaymentList";

export const dynamic = "force-dynamic";

export default async function CustomerPaymentsPage() {
  const profile = await requireUserRole("couple");
  const through = new Date().toISOString();
  const payments = await listAccountPayments(profile.clerkUserId, "couple");
  return (
    <>
      <WorkspaceActivityRead section="payments" through={through} />
      <PaymentList payments={payments} role="couple" />
    </>
  );
}
