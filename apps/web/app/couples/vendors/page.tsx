import { requireUserRole } from "@/lib/accounts";
import VendorSearchClient from "./vendor-search-client";
export const dynamic = "force-dynamic";
export default async function CustomerVendorsPage() {
  await requireUserRole("couple");
  return <VendorSearchClient />;
}
