import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { before, after, test, mock } from "node:test";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { neonConfig } from "@neondatabase/serverless";
import { setupDatabaseSchema } from "../db/setup";
import { seedMarketplace } from "../db/seed";
import { saveVendorProfileAndListing } from "../lib/vendor-listings";
import { getOwnedVendor } from "../lib/vendor-workspace";
import { createEnquiry } from "../lib/messaging";
import { getQuoteForAccount, getBookingForAccount, createConversationQuote, respondToQuote } from "../lib/quotes";
import { configureVendorPayoutProfile, removeVendorPayoutProfile, initializeBookingPayment, reconcilePaystackPayment,
  getBookingPaymentSummary, releaseBookingPayment, openPaymentDispute, resolvePaymentDispute,
  reconcileAdminPayment, initiatePaymentRefund } from "../lib/payments";

let actor: string | null = "customer-a";
mock.module("@clerk/nextjs/server", { namedExports: { auth: async () => ({ userId: actor }), currentUser: async () => null } });
mock.module("../app/components/WorkspaceHeader", { namedExports: { WorkspaceHeader: () => null } });
mock.module("../app/bookings/[bookingId]/booking-review-panel", { defaultExport: () => null });
const BookingDetail = (await import("../app/bookings/[bookingId]/booking-detail-client")).default;
const { PaymentList } = await import("../app/components/PaymentList");
const initializeApi = await import("../app/api/payments/initialize/route");
const releaseApi = await import("../app/api/payments/release/route");
const originalProviderFetch = globalThis.fetch;
const oldSecret = process.env.PAYSTACK_SECRET_KEY;
const providerCalls: Array<{ path: string; body: Record<string, unknown> }> = [];
let providerFailure = false;
let nextVerification: Record<string, unknown> = {};
let accountVersion = 0;
before(() => {
  process.env.PAYSTACK_SECRET_KEY = "sk_test_isolated_fixture";
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://api.paystack.co", "Payment tests must never contact a real provider");
    const body = JSON.parse(String(init?.body || "{}"));
    providerCalls.push({ path: url.pathname, body });
    if (providerFailure) return Response.json({ status: false, message: "Test provider failure" }, { status: 503 });
    if (url.pathname === "/bank/resolve") return Response.json({ status: true, data: { account_name: "Vendor A" } });
    if (url.pathname === "/subaccount") { assert.equal(body.settlement_bank, "058"); assert.equal(body.bank_code, undefined); return Response.json({ status: true, data: { subaccount_code: `ACCT_fixture_${++accountVersion}`, active: true, domain: "test" } }); }
    if (url.pathname === "/transferrecipient") return Response.json({ status: true, data: { recipient_code: "RCP_legacy" } });
    if (url.pathname === "/transaction/initialize") return Response.json({ status: true, data: { reference: body.reference, authorization_url: "https://checkout.paystack.com/fixture", access_code: "fixture" } });
    if (url.pathname.startsWith("/transaction/verify/")) return Response.json({ status: true, data: nextVerification });
    assert.fail(`Unexpected provider operation: ${url.pathname}`);
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = originalProviderFetch;
  if (oldSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY; else process.env.PAYSTACK_SECRET_KEY = oldSecret;
});
const postgres = new PGlite();
const originalFetch = neonConfig.fetchFunction;
const originalUrl = process.env.DATABASE_URL;

before(async () => {
  // Exercise the actual Neon + Drizzle clients against isolated PostgreSQL,
  // including transaction rollback. Tests never connect to a real Neon project.
  process.env.DATABASE_URL = "postgresql://test:test@isolated.invalid/test";
  neonConfig.fetchFunction = async (_url: string | URL | Request, options?: RequestInit) => {
    const body = JSON.parse(String(options?.body));
    const queries = body.queries ?? [body];

    const execute = async (db: PGlite | Transaction) => {
      const results = [];
      for (const { query, params } of queries) {

        const result = await db.query<unknown[]>(query, params, { rowMode: "array" });
        results.push({
          fields: result.fields,
          rows: result.rows.map((row) => row.map((value, index) => {
            if (value === null) return null;
            if (typeof value === "boolean") return value ? "t" : "f";
            if (value instanceof Date) return result.fields[index].dataTypeID === 1082 ? value.toISOString().slice(0,10) : value.toISOString();
            if (typeof value === "object") return JSON.stringify(value);
            return String(value);
          })),
          rowCount: result.rowCount ?? result.affectedRows ?? result.rows.length,
          command: result.command,
        });
      }
      return results;
    };
    try {
      const results = body.queries
        ? await postgres.transaction(execute)
        : await execute(postgres);
      return Response.json(body.queries ? { results } : results[0]);
    } catch (error) {
      const failure = error as Error & { code?: string };
      return Response.json({ message: failure.message, code: failure.code }, { status: 400 });
    }
  };
  await setupDatabaseSchema();
  await seedMarketplace();
  for (const [id,role] of [["customer-a","couple"],["customer-b","couple"],["vendor-a","vendor"]]) await postgres.query("INSERT INTO smitten_users(clerk_user_id,email,full_name,role) VALUES($1,$2,$1,$3)", [id,`${id}@example.test`,role]);
});

after(async () => {
  neonConfig.fetchFunction = originalFetch;
  if (originalUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalUrl;
  await postgres.close();
});


let vendorId = "", directId = "", legacyId = "";
const quoteInput = { title: "Wedding decoration", items: [{ title: "Decoration", quantity: 1, unitPrice: 100000 }], paymentPlan: "deposit" as const, depositType: "percentage" as const, depositValue: 30 };
async function booking() {
  const enquiry = await createEnquiry("customer-a", { vendorId, weddingDate: "2027-06-19", weddingLocation: "Lagos", contactName: "Customer A", contactEmail: "customer-a@example.test", message: "Please quote for decoration." });
  const quote = await createConversationQuote(enquiry.conversationId, "vendor-a", quoteInput);
  return (await respondToQuote(quote.id, "customer-a", "accept")).booking!;
}
async function summary(id = directId) { return (await getBookingPaymentSummary(id, "customer-a", "couple"))!; }
function verify(reference: string, amount: number, subaccountCode?: string) {
  nextVerification = { status: "success", reference, amount: amount * 100, currency: "NGN", paid_at: new Date().toISOString(), subaccount: subaccountCode ? { subaccount_code: subaccountCode } : {} };
}
const request = (bookingId: string) => new Request("https://smitten.example/api/payments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId }) });

test("migration preserves old bookings and money records while new bookings use direct settlement", async () => {
  await saveVendorProfileAndListing({ clerkUserId: "vendor-a", businessName: "Pilot Decoration", contactName: "Vendor A", businessEmail: "vendor-a@example.test", phone: "08000000000", yearsInBusiness: "3", primaryService: "Decoration", location: "Lagos", state: "Lagos", travelDistance: "Nationwide", startingPrice: "100000", instagram: "", about: "Wedding decoration across Lagos." });
  vendorId = String((await getOwnedVendor("vendor-a"))!.id);
  legacyId = (await booking()).id;
  await postgres.query("INSERT INTO payment_orders(id,booking_id,customer_clerk_user_id,vendor_owner_clerk_user_id,provider_reference,amount,status,funds_status) VALUES('old-payment',$1,'customer-a','vendor-a','old-reference',30000,'paid','held')", [legacyId]);
  // Reproduce the pre-change schema, then run the real deployment migration.
  await postgres.exec("ALTER TABLE bookings DROP COLUMN settlement_mode; ALTER TABLE payment_orders DROP COLUMN settlement_mode; ALTER TABLE payment_orders DROP COLUMN vendor_subaccount_code;");
  await setupDatabaseSchema();
  assert.equal((await summary(legacyId)).settlementMode, "legacy_hold");
  assert.equal((await summary(legacyId)).fundsStatus, "held");
  directId = (await booking()).id;
  assert.equal((await summary()).settlementMode, "direct");
  await setupDatabaseSchema();
  assert.equal((await summary(legacyId)).settlementMode, "legacy_hold");
  assert.equal((await summary()).settlementMode, "direct");
});

test("checkout rejects missing settlement accounts and unauthorized customers before provider initialization", async () => {
  const count = providerCalls.length;
  const crossSite = new Request("https://smitten.example/api/payments", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://other.example" }, body: JSON.stringify({ bookingId: directId }) });
  assert.equal((await initializeApi.POST(crossSite)).status, 403);
  assert.equal((await initializeApi.POST(request(directId))).status, 409);
  actor = "customer-b"; assert.equal((await initializeApi.POST(request(directId))).status, 404);
  actor = null; assert.equal((await initializeApi.POST(request(directId))).status, 401);
  actor = "customer-a";
  assert.equal(providerCalls.length, count);
  await postgres.query("INSERT INTO vendor_payout_profiles(vendor_owner_clerk_user_id,recipient_code,status) VALUES('vendor-a','RCP_existing','verified')");
  assert.equal((await initializeApi.POST(request(directId))).status, 409, "Legacy recipients cannot be used as settlement subaccounts");
});

test("vendor account setup creates a zero-commission Paystack subaccount and preserves legacy recipients", async () => {
  const profile = await configureVendorPayoutProfile("vendor-a", { bankCode: "058", bankName: "GTBank", accountNumber: "0123456789" });
  assert.equal(profile.directSettlementReady, true); assert.equal(profile.recipientCode, "RCP_existing");
  assert.equal(profile.accountLast4, "6789"); assert.ok(!JSON.stringify(profile).includes("0123456789"));
  const call = providerCalls.findLast(c => c.path === "/subaccount")!;
  assert.equal(call.body.percentage_charge, 0); assert.equal(call.body.settlement_bank, "058");
  const [row] = (await postgres.query<{subaccount_code:string}>("SELECT subaccount_code FROM vendor_payout_profiles")).rows;
  assert.equal(row.subaccount_code, "ACCT_fixture_1");
});

test("deposit is routed to vendor settlement and verified without becoming held or awaiting release", async () => {
  const response = await initializeApi.POST(request(directId)); assert.equal(response.status, 201);
  const payment = await response.json(); assert.equal(payment.amount, 30000); assert.equal(payment.purpose, "deposit");
  const call = providerCalls.findLast(c => c.path === "/transaction/initialize")!;
  assert.equal(call.body.subaccount, "ACCT_fixture_1"); assert.equal(call.body.bearer, "subaccount"); assert.equal(call.body.transaction_charge, 0);
  verify(payment.reference, 30000, "ACCT_fixture_1");
  await reconcilePaystackPayment(payment.reference); await reconcilePaystackPayment(payment.reference);
  const view = await summary(); assert.equal(view.paid, 30000); assert.equal(view.balanceDue, 70000); assert.equal(view.fundsStatus, "provider_managed");
  assert.equal(view.releaseEnabled, false); assert.equal(view.releaseStatus, "not_ready");
  const notifications = (await postgres.query<{body:string}>("SELECT body FROM notifications WHERE unique_key LIKE '%:direct:%'")).rows;
  assert.equal(notifications.length, 2); assert.ok(notifications.every(n => !/protected|awaiting.*release|paused/.test(n.body)));
});

test("bank changes preserve in-flight payment destinations; new checkouts use the new account", async () => {
  const balance = await initializeBookingPayment(directId, "customer-a", "https://smitten.example");
  assert.equal(balance.amount, 70000);
  await configureVendorPayoutProfile("vendor-a", { bankCode: "058", bankName: "GTBank", accountNumber: "1123456789" });
  assert.ok(!providerCalls.some(c => c.path.startsWith("/subaccount/")), "Changing accounts must not deactivate existing settlement destinations");
  verify(balance.reference, 70000, "ACCT_wrong");
  await assert.rejects(reconcilePaystackPayment(balance.reference), /PAYMENT_MISMATCH/);
  verify(balance.reference, 70000, "ACCT_fixture_1");
  await reconcilePaystackPayment(balance.reference);
  const view = await summary(); assert.equal(view.paid, 100000); assert.equal(view.outstanding, 0); assert.equal(view.fundsStatus, "provider_managed");
  const newBooking = await booking();
  const next = await initializeBookingPayment(newBooking.id, "customer-a", "https://smitten.example");
  assert.equal(providerCalls.findLast(c => c.path === "/transaction/initialize")!.body.subaccount, "ACCT_fixture_2");
  assert.equal(next.amount, 30000);
});

test("support reports and resolution do not pause settlement or enable automatic refunds", async () => {
  await assert.rejects(openPaymentDispute(directId, "customer-b", "Wrong account trying to report"), /PAYMENT_NOT_FOUND/);
  await openPaymentDispute(directId, "customer-a", "The agreed backdrop was not supplied.");
  assert.equal((await summary()).caseStatus, "dispute_open"); assert.equal((await summary()).fundsStatus, "provider_managed");
  await assert.rejects(openPaymentDispute(directId, "customer-a", "Duplicate report about backdrop"), /DISPUTE_ALREADY_OPEN/);
  const payment = (await summary()).payments.find(p => p.status === "paid")!;
  await assert.rejects(initiatePaymentRefund(payment.id, "vendor-a", "Refund requested"), /DIRECT_REFUND_REQUIRES_REVIEW/);
  await resolvePaymentDispute(payment.id, "vendor-a");
  assert.equal((await summary()).caseStatus, "none"); assert.equal((await summary()).fundsStatus, "provider_managed");
  assert.equal((await releaseApi.POST(request(directId))).status, 409);
  await assert.rejects(releaseBookingPayment(directId, "customer-a"), /CUSTOMER_RELEASE_NOT_REQUIRED/);
  assert.ok(!providerCalls.some(c => c.path === "/transfer" || c.path === "/refund"));
});

test("legacy complaints still protect held funds and resolve under the original terms", async () => {
  await openPaymentDispute(legacyId, "customer-a", "A problem with the older booking");
  assert.equal((await summary(legacyId)).fundsStatus, "disputed");
  await resolvePaymentDispute("old-payment", "vendor-a");
  assert.equal((await summary(legacyId)).fundsStatus, "held");
});

test("provider failures, disconnected accounts and test/live mismatch cannot silently collect into Smitten", async () => {
  const created = await booking();
  providerFailure = true;
  await assert.rejects(initializeBookingPayment(created.id, "customer-a", "https://smitten.example"));
  providerFailure = false;
  const failed = (await postgres.query<{status:string}>("SELECT status FROM payment_orders WHERE booking_id=$1",[created.id])).rows;
  assert.equal(failed[0].status, "failed");
  process.env.PAYSTACK_SECRET_KEY = "sk_live_isolated_fixture";
  await assert.rejects(initializeBookingPayment(created.id, "customer-a", "https://smitten.example"), /VENDOR_SETTLEMENT_ACCOUNT_REQUIRED/);
  process.env.PAYSTACK_SECRET_KEY = "sk_test_isolated_fixture";
  await removeVendorPayoutProfile("vendor-a");
  await assert.rejects(initializeBookingPayment(created.id, "customer-a", "https://smitten.example"), /VENDOR_SETTLEMENT_ACCOUNT_REQUIRED/);
  assert.equal((await summary()).vendorPayoutReady, false);
});

test("admin reconciliation repairs direct payments to provider-managed status and checks the original destination", async () => {
  const [row] = (await postgres.query<{id:string;provider_reference:string;vendor_subaccount_code:string}>("SELECT * FROM payment_orders WHERE status='pending' AND settlement_mode='direct' LIMIT 1")).rows;
  verify(row.provider_reference, 30000, "ACCT_wrong");
  assert.equal((await reconcileAdminPayment(row.id, "vendor-a")).reconciliation.result, "needs_attention");
  verify(row.provider_reference, 30000, row.vendor_subaccount_code);
  const result = await reconcileAdminPayment(row.id, "vendor-a");
  assert.equal(result.payment.fundsStatus, "provider_managed"); assert.equal(result.reconciliation.result, "repaired");
});


test("customer and vendor screens omit customer release and payout-pause promises for direct payments", async () => {
  const booking = (await getBookingForAccount(directId, "customer-a", "couple"))!;
  const quote = (await getQuoteForAccount(booking.quoteId, "customer-a", "couple"))!;
  const paymentSummary = await summary();
  for (const role of ["couple", "vendor"] as const) {
    const html = renderToStaticMarkup(createElement(BookingDetail, { booking, quote, role, paymentSummary, reviewState: null }));
    assert.ok(html.includes("No customer release is required"));
    assert.ok(!html.includes("Release vendor payout"));
    assert.ok(!html.includes("Awaiting customer release"));
    assert.ok(!html.includes("Pause payout &amp; report"));
  }
  const html = renderToStaticMarkup(createElement(PaymentList, { role: "vendor", payments: paymentSummary.payments.map(p => ({...p, vendorName: "Vendor", customerName: "Customer", serviceSummary: "Decoration", weddingDate: null, weddingLocation: "Lagos"})) }));
  assert.ok(html.includes("Paystack settlement"));
  assert.ok(!html.includes("Awaiting customer release"));
  const legacy = renderToStaticMarkup(createElement(BookingDetail, { booking, quote, role: "couple", paymentSummary: await summary(legacyId), reviewState: null }));
  assert.ok(legacy.includes("Existing protected booking"));
});
