import { WorkspaceActivityRead } from "../../components/WorkspaceActivityRead";
import { auth } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";
import { requireActiveUserProfile } from "@/lib/accounts";
import { getQuoteForAccount } from "@/lib/quotes";
import QuoteDetailClient from "./quote-detail-client";

export const dynamic = "force-dynamic";

export default async function QuoteDetailPage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { userId } = await auth();
  if (!userId) redirect("/couples/sign-up?mode=signin");

  const profile = await requireActiveUserProfile(userId);
  if (!profile) redirect("/account/setup");

  const { quoteId } = await params;
  const through=new Date().toISOString();
  const quote = await getQuoteForAccount(quoteId, userId, profile.role);
  if (!quote) notFound();

  return <>{profile.role==="couple" && <WorkspaceActivityRead section="quotes" through={through} id={quote.id}/>}<QuoteDetailClient quote={quote} role={profile.role} /></>;
}
