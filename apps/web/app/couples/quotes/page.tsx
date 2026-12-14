import { WorkspaceActivityRead } from "../../components/WorkspaceActivityRead";
import { requireUserRole } from "@/lib/accounts";
import { listAccountQuotes } from "@/lib/quotes";
import { CommerceList } from "../../components/CommerceList";
export const dynamic = "force-dynamic";
export default async function CustomerQuotesPage() {
  const p = await requireUserRole("couple");
  const through = new Date().toISOString();
  const quotes = await listAccountQuotes(p.clerkUserId, "couple");
  return (
    <>
      <WorkspaceActivityRead section="quotes" through={through} />
      <CommerceList role="couple" kind="quotes" quotes={quotes} />
    </>
  );
}
