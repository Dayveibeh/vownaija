import crypto from "node:crypto";
import { getSql } from "@/db";
import {
  notifyDisputeOpened,
  notifyDisputeResolved,
  notifyPaymentPaid,
  notifyPayoutFailed,
  notifyPayoutProcessing,
  notifyPayoutReleased,
  notifyRefundStatus,
} from "@/lib/notifications";

export type PaymentStatus = "created" | "pending" | "paid" | "failed" | "cancelled" | "refunded";
export type SettlementMode = "legacy_hold" | "direct";
export type FundsStatus = "not_received" | "held" | "releasable" | "released" | "refunded" | "disputed" | "provider_managed";
export type PayoutReleaseStatus = "not_ready" | "ready" | "queued" | "processing" | "released" | "failed";
export type PaymentCaseStatus = "none" | "dispute_open" | "refund_processing" | "refund_needs_attention" | "refund_processed" | "refund_failed";
export type ReconciliationResult = "matched" | "repaired" | "needs_attention";

export type PaymentView = {
  id: string;
  settlementMode: SettlementMode;
  bookingId: string;
  provider: "paystack";
  providerReference: string;
  purpose: "full" | "deposit" | "balance";
  amount: number;
  currencyCode: "NGN";
  status: PaymentStatus;
  fundsStatus: FundsStatus;
  authorizationUrl: string | null;
  paidAt: string | null;
  createdAt: string;
};

export type PaystackBank = { name: string; code: string };
export type VendorPayoutProfileView = {
  provider: "paystack";
  recipientCode: string | null;
  directSettlementReady: boolean;
  accountName: string | null;
  bankName: string | null;
  accountLast4: string | null;
  status: "unconfigured" | "pending" | "verified" | "disabled";
  providerConfigured: boolean;
};

export type AccountPaymentView = PaymentView & {
  vendorName: string;
  customerName: string;
  serviceSummary: string;
  weddingDate: string | null;
  weddingLocation: string;
};

export type BookingPaymentSummary = {
  bookingId: string;
  settlementMode: SettlementMode;
  total: number;
  paid: number;
  outstanding: number;
  paymentPlan: "full" | "deposit";
  depositAmount: number;
  depositPaid: number;
  depositDue: number;
  balanceDue: number;
  nextPaymentAmount: number;
  nextPaymentPurpose: "full" | "deposit" | "balance" | null;
  currencyCode: "NGN";
  providerConfigured: boolean;
  paymentStatus: "unpaid" | "partially_paid" | "paid" | "refunded";
  fundsStatus: FundsStatus | "not_started";
  releaseStatus: PayoutReleaseStatus;
  vendorPayoutReady: boolean;
  payoutMode: "test" | "live" | "unconfigured";
  releaseEnabled: boolean;
  simulationEnabled: boolean;
  releaseAt: string | null;
  caseStatus: PaymentCaseStatus;
  caseReason: string | null;
  caseOpenedAt: string | null;
  payments: PaymentView[];
};

type PaystackInitializeResponse = {
  status: boolean;
  message: string;
  data?: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
};

type PaystackVerifyResponse = {
  status: boolean;
  message: string;
  data?: {
    status: string;
    reference: string;
    amount: number;
    currency: string;
    paid_at?: string | null;
    customer?: { email?: string };
    subaccount?: { subaccount_code?: string };
  };
};

type PaystackTransferResponse = {
  status: boolean;
  message: string;
  data?: {
    status: string;
    reference: string;
    amount: number;
    currency: string;
    transfer_code?: string | null;
    transferred_at?: string | null;
  };
};

type PaystackRefundResponse = {
  status: boolean;
  message: string;
  data?: {
    id?: number;
    status?: string;
    amount?: number;
    currency?: string;
    transaction_reference?: string;
    refund_reference?: string | null;
  };
};

function money(value: unknown) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

function iso(value: unknown) {
  if (!value) return null;
  return new Date(String(value)).toISOString();
}

function paystackSecret() {
  return process.env.PAYSTACK_SECRET_KEY?.trim() || "";
}

export function isPaystackConfigured() {
  return Boolean(paystackSecret());
}

export function paystackMode(): "test" | "live" | "unconfigured" {
  const secret = paystackSecret();
  if (secret.startsWith("sk_test_")) return "test";
  if (secret.startsWith("sk_live_")) return "live";
  return secret ? "live" : "unconfigured";
}

export function isPayoutSimulationEnabled() {
  return paystackMode() === "test" && process.env.SMITTEN_SIMULATE_PAYOUTS === "true";
}

export function isPayoutReleaseEnabled() {
  const mode = paystackMode();
  return mode === "test" || (mode === "live" && process.env.SMITTEN_ENABLE_LIVE_PAYOUTS === "true");
}

export function isRefundEnabled() {
  const mode = paystackMode();
  return mode === "test" || (mode === "live" && process.env.SMITTEN_ENABLE_LIVE_REFUNDS === "true");
}

async function expireStalePaymentAttempts() {
  const sql = getSql();
  const rows = await sql`
    UPDATE payment_orders
    SET status='cancelled',updated_at=now()
    WHERE status IN ('created','pending')
      AND created_at < now() - interval '24 hours'
    RETURNING id
  `;

  for (const row of rows) {
    await sql`
      INSERT INTO payment_events(id,payment_order_id,event_type,payload)
      VALUES(
        ${crypto.randomUUID()},
        ${String(row.id)},
        'payment.expired',
        '{"reason":"checkout_not_completed_within_24_hours"}'::jsonb
      )
    `;
  }
}

function mapPayment(row: Record<string, unknown>): PaymentView {
  return {
    id: String(row.id),
    settlementMode: row.settlement_mode === "direct" ? "direct" : "legacy_hold",
    bookingId: String(row.booking_id),
    provider: "paystack",
    providerReference: String(row.provider_reference),
    purpose: String(row.purpose) as PaymentView["purpose"],
    amount: money(row.amount),
    currencyCode: "NGN",
    status: String(row.status) as PaymentStatus,
    fundsStatus: String(row.funds_status) as FundsStatus,
    authorizationUrl: row.authorization_url ? String(row.authorization_url) : null,
    paidAt: iso(row.provider_paid_at),
    createdAt: iso(row.created_at) ?? new Date().toISOString(),
  };
}

async function paystackRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const secret = paystackSecret();
  if (!secret) throw new Error("PAYSTACK_NOT_CONFIGURED");
  const response = await fetch("https://api.paystack.co" + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  const payload = await response.json() as T & { message?: string };
  if (!response.ok) throw new Error((payload as { message?: string }).message || "PAYSTACK_REQUEST_FAILED");
  return payload;
}

async function insertPaymentEventOnce(
  paymentOrderId: string,
  eventType: string,
  payload: Record<string, unknown>,
  eventKey: string,
) {
  const rows = await getSql()`
    INSERT INTO payment_events(id,payment_order_id,event_type,event_key,payload)
    VALUES(${crypto.randomUUID()},${paymentOrderId},${eventType},${eventKey},${JSON.stringify(payload)}::jsonb)
    ON CONFLICT DO NOTHING
    RETURNING id
  `;
  return Boolean(rows[0]);
}

export async function claimPaystackWebhookEvent(
  rawBody: string,
  eventType: string,
  providerReference: string | null,
  payload: Record<string, unknown>,
) {
  const sql = getSql();
  const eventKey = crypto.createHash("sha256").update(rawBody).digest("hex");

  const inserted = await sql`
    INSERT INTO provider_webhook_events(
      event_key,provider,event_type,provider_reference,payload,status,received_at,updated_at
    ) VALUES(
      ${eventKey},'paystack',${eventType},${providerReference},${JSON.stringify(payload)}::jsonb,'processing',now(),now()
    )
    ON CONFLICT (event_key) DO NOTHING
    RETURNING event_key
  `;
  if (inserted[0]) return { eventKey, shouldProcess: true, duplicate: false };

  const reclaimed = await sql`
    UPDATE provider_webhook_events
    SET status='processing',error_message=NULL,updated_at=now()
    WHERE event_key=${eventKey}
      AND (
        status='failed'
        OR (status='processing' AND updated_at < now() - interval '5 minutes')
      )
    RETURNING event_key
  `;
  if (reclaimed[0]) return { eventKey, shouldProcess: true, duplicate: true };

  return { eventKey, shouldProcess: false, duplicate: true };
}

export async function finishPaystackWebhookEvent(eventKey: string, errorMessage?: string | null) {
  await getSql()`
    UPDATE provider_webhook_events
    SET status=${errorMessage ? "failed" : "processed"},
        error_message=${errorMessage ?? null},
        processed_at=${errorMessage ? null : new Date()},
        updated_at=now()
    WHERE event_key=${eventKey}
  `;
}

export async function getBookingPaymentSummary(
  bookingId: string,
  userId: string,
  role: "couple" | "vendor" | "admin",
): Promise<BookingPaymentSummary | null> {
  const sql = getSql();
  await expireStalePaymentAttempts();

  const bookingRows = await sql`
    SELECT id,total,currency_code,payment_plan,deposit_amount,settlement_mode,customer_clerk_user_id,vendor_owner_clerk_user_id
    FROM bookings
    WHERE id=${bookingId}
      AND (
        (${role}='couple' AND customer_clerk_user_id=${userId})
        OR
        (${role}<>'couple' AND vendor_owner_clerk_user_id=${userId})
      )
    LIMIT 1
  `;
  const booking = bookingRows[0];
  if (!booking) return null;

  const paymentRows = await sql`
    SELECT * FROM payment_orders
    WHERE booking_id=${bookingId}
    ORDER BY created_at DESC
  `;
  const payments = paymentRows.map((row) => mapPayment(row as Record<string, unknown>));
  const total = money(booking.total);
  const paid = payments.filter((payment) => payment.status === "paid").reduce((sum, payment) => sum + payment.amount, 0);
  const outstanding = Math.max(0, total - paid);
  const paymentPlan = String(booking.payment_plan ?? "full") === "deposit" ? "deposit" : "full";
  const configuredDeposit = paymentPlan === "deposit" ? money(booking.deposit_amount) : total;
  const depositAmount = Math.min(total, Math.max(0, configuredDeposit || total));
  const depositPaid = Math.min(paid, depositAmount);
  const depositDue = Math.max(0, depositAmount - paid);
  const balanceDue = paymentPlan === "deposit" && paid >= depositAmount ? outstanding : Math.max(0, total - depositAmount);
  const nextPaymentPurpose: BookingPaymentSummary["nextPaymentPurpose"] =
    outstanding <= 0
      ? null
      : paymentPlan === "deposit" && paid < depositAmount
        ? "deposit"
        : paymentPlan === "deposit"
          ? "balance"
          : "full";
  const nextPaymentAmount =
    nextPaymentPurpose === "deposit" ? depositDue : nextPaymentPurpose ? outstanding : 0;

  let paymentStatus: BookingPaymentSummary["paymentStatus"] = "unpaid";
  if (paid >= total && total > 0) paymentStatus = "paid";
  else if (paid > 0) paymentStatus = "partially_paid";
  else if (payments.some((payment) => payment.status === "refunded")) paymentStatus = "refunded";

  const latestPaid = payments.find((payment) => payment.status === "paid");
  const vendorPayoutRows = await sql`
    SELECT status,recipient_code,subaccount_code,provider_mode
    FROM vendor_payout_profiles
    WHERE vendor_owner_clerk_user_id=${String(booking.vendor_owner_clerk_user_id)}
    LIMIT 1
  `;
  const settlementMode = booking.settlement_mode === "direct" ? "direct" : "legacy_hold";
  const vendorPayoutReady =
    String(vendorPayoutRows[0]?.status ?? "") === "verified" &&
    (settlementMode === "direct"
      ? Boolean(vendorPayoutRows[0]?.subaccount_code) && vendorPayoutRows[0]?.provider_mode === paystackMode()
      : Boolean(vendorPayoutRows[0]?.recipient_code));

  const releaseRows = await sql`
    SELECT pr.status,pr.provider_transfer_reference,pr.released_at
    FROM payout_releases pr
    JOIN payment_orders p ON p.id=pr.payment_order_id
    WHERE p.booking_id=${bookingId}
    ORDER BY pr.created_at DESC
    LIMIT 1
  `;
  const latestReleaseStatus = releaseRows[0]?.status ? String(releaseRows[0].status) : "";

  const caseRows = await sql`
    SELECT case_type,status,reason,created_at
    FROM payment_cases
    WHERE booking_id=${bookingId}
    ORDER BY created_at DESC
    LIMIT 1
  `;
  const latestCase = caseRows[0];
  let caseStatus: PaymentCaseStatus = "none";
  if (latestCase?.case_type === "dispute" && latestCase.status === "open") caseStatus = "dispute_open";
  else if (latestCase?.case_type === "refund" && ["open","processing"].includes(String(latestCase.status))) caseStatus = "refund_processing";
  else if (latestCase?.case_type === "refund" && latestCase.status === "needs_attention") caseStatus = "refund_needs_attention";
  else if (latestCase?.case_type === "refund" && latestCase.status === "processed") caseStatus = "refund_processed";
  else if (latestCase?.case_type === "refund" && latestCase.status === "failed") caseStatus = "refund_failed";

  let releaseStatus: PayoutReleaseStatus = "not_ready";
  if (latestPaid?.fundsStatus === "released" || latestReleaseStatus === "paid") releaseStatus = "released";
  else if (latestReleaseStatus === "processing") releaseStatus = "processing";
  else if (latestReleaseStatus === "queued") releaseStatus = "queued";
  else if (latestReleaseStatus === "failed" || latestReleaseStatus === "cancelled") releaseStatus = "failed";
  else if (
    latestPaid &&
    ["held", "releasable"].includes(latestPaid.fundsStatus) &&
    vendorPayoutReady
  ) releaseStatus = "ready";

  return {
    bookingId,
    settlementMode,
    total,
    paid,
    outstanding,
    paymentPlan,
    depositAmount,
    depositPaid,
    depositDue,
    balanceDue,
    nextPaymentAmount,
    nextPaymentPurpose,
    currencyCode: "NGN",
    providerConfigured: isPaystackConfigured(),
    paymentStatus,
    fundsStatus: latestPaid?.fundsStatus ?? "not_started",
    releaseStatus,
    vendorPayoutReady,
    payoutMode: paystackMode(),
    releaseEnabled: settlementMode === "legacy_hold" && isPayoutReleaseEnabled(),
    simulationEnabled: isPayoutSimulationEnabled(),
    releaseAt: iso(releaseRows[0]?.released_at),
    caseStatus,
    caseReason: latestCase?.reason ? String(latestCase.reason) : null,
    caseOpenedAt: iso(latestCase?.created_at),
    payments,
  };
}

export async function initializeBookingPayment(
  bookingId: string,
  customerUserId: string,
  callbackOrigin: string,
) {
  const sql = getSql();

  const rows = await sql`
    SELECT b.*,u.email AS customer_email
    FROM bookings b
    JOIN smitten_users u ON u.clerk_user_id=b.customer_clerk_user_id
    WHERE b.id=${bookingId}
      AND b.customer_clerk_user_id=${customerUserId}
      AND b.status='confirmed'
    LIMIT 1
  `;
  const booking = rows[0];
  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  await expireStalePaymentAttempts();
  const paidRows = await sql`
    SELECT COALESCE(SUM(amount),0) AS paid
    FROM payment_orders
    WHERE booking_id=${bookingId} AND status='paid'
  `;
  const total = money(booking.total);
  const paid = money(paidRows[0]?.paid);
  const outstanding = Math.max(0, total - paid);
  if (outstanding <= 0) throw new Error("BOOKING_ALREADY_PAID");
  if (!isPaystackConfigured()) throw new Error("PAYSTACK_NOT_CONFIGURED");

  const settlementMode = booking.settlement_mode === "direct" ? "direct" : "legacy_hold";
  let subaccountCode: string | null = null;
  if (settlementMode === "direct") {
    const [profile] = await sql`SELECT status,subaccount_code,provider_mode FROM vendor_payout_profiles
      WHERE vendor_owner_clerk_user_id=${String(booking.vendor_owner_clerk_user_id)} LIMIT 1`;
    if (profile?.status !== "verified" || !profile.subaccount_code || profile.provider_mode !== paystackMode()) {
      throw new Error("VENDOR_SETTLEMENT_ACCOUNT_REQUIRED");
    }
    subaccountCode = String(profile.subaccount_code);
  }

  const paymentPlan = String(booking.payment_plan ?? "full") === "deposit" ? "deposit" : "full";
  const depositAmount = paymentPlan === "deposit"
    ? Math.min(total, Math.max(0, money(booking.deposit_amount)))
    : total;
  const purpose: PaymentView["purpose"] =
    paymentPlan === "deposit" && paid < depositAmount
      ? "deposit"
      : paymentPlan === "deposit"
        ? "balance"
        : "full";
  const amount = purpose === "deposit" ? Math.max(0, depositAmount - paid) : outstanding;
  if (amount <= 0) throw new Error("BOOKING_ALREADY_PAID");

  const id = crypto.randomUUID();
  const reference = "smitten_" + crypto.randomUUID().replace(/-/g, "");
  const now = new Date();

  await sql`
    INSERT INTO payment_orders (
      id,booking_id,customer_clerk_user_id,vendor_owner_clerk_user_id,provider,
      provider_reference,purpose,amount,currency_code,status,funds_status,settlement_mode,vendor_subaccount_code,created_at,updated_at
    ) VALUES (
      ${id},${bookingId},${customerUserId},${String(booking.vendor_owner_clerk_user_id)},'paystack',
      ${reference},${purpose},${amount},'NGN','created','not_received',${settlementMode},${subaccountCode},${now},${now}
    )
  `;

  try {
    const callbackUrl = new URL("/api/payments/paystack/callback", callbackOrigin);
    const response = await paystackRequest<PaystackInitializeResponse>("/transaction/initialize", {
      method: "POST",
      body: JSON.stringify({
        email: String(booking.customer_email),
        amount: Math.round(amount * 100),
        currency: "NGN",
        reference,
        callback_url: callbackUrl.toString(),
        // Zero platform commission. Paystack settles directly to the vendor,
        // less its processing fee, without a customer-controlled release.
        ...(subaccountCode ? { subaccount: subaccountCode, transaction_charge: 0, bearer: "subaccount" } : {}),
        metadata: {
          smitten_booking_id: bookingId,
          smitten_payment_order_id: id,
          smitten_payment_purpose: purpose,
        },
      }),
    });

    if (!response.status || !response.data?.authorization_url || !response.data.access_code) {
      throw new Error(response.message || "PAYSTACK_INITIALIZE_FAILED");
    }

    await sql`
      UPDATE payment_orders
      SET status='pending',
          provider_access_code=${response.data.access_code},
          authorization_url=${response.data.authorization_url},
          updated_at=now()
      WHERE id=${id}
    `;
    await sql`
      INSERT INTO payment_events(id,payment_order_id,event_type,payload)
      VALUES(${crypto.randomUUID()},${id},'payment.initialized',${JSON.stringify({ reference, amount, purpose })}::jsonb)
    `;

    return {
      paymentId: id,
      reference,
      authorizationUrl: response.data.authorization_url,
      amount,
      purpose,
    };
  } catch (error) {
    await sql`UPDATE payment_orders SET status='failed',updated_at=now() WHERE id=${id}`;
    throw error;
  }
}

export async function reconcilePaystackPayment(reference: string) {
  const sql = getSql();
  const rows = await sql`SELECT * FROM payment_orders WHERE provider_reference=${reference} LIMIT 1`;
  const order = rows[0];
  if (!order) throw new Error("PAYMENT_NOT_FOUND");

  if (String(order.status) === "paid") {
    return { payment: mapPayment(order as Record<string, unknown>), bookingId: String(order.booking_id) };
  }

  const response = await paystackRequest<PaystackVerifyResponse>(`/transaction/verify/${encodeURIComponent(reference)}`, { method: "GET" });
  const data = response.data;
  if (!response.status || !data) throw new Error("PAYSTACK_VERIFY_FAILED");

  const expectedKobo = Math.round(money(order.amount) * 100);
  if (data.reference !== reference || String(data.currency).toUpperCase() !== "NGN" || Number(data.amount) !== expectedKobo
    || (order.settlement_mode === "direct" && (!order.vendor_subaccount_code || data.subaccount?.subaccount_code !== order.vendor_subaccount_code))) {
    throw new Error("PAYMENT_MISMATCH");
  }

  if (data.status === "success") {
    const paidAt = data.paid_at ? new Date(data.paid_at) : new Date();
    const updated = await sql`
      UPDATE payment_orders
      SET status='paid',funds_status=${order.settlement_mode === "direct" ? "provider_managed" : "held"},provider_paid_at=${paidAt},updated_at=now()
      WHERE id=${String(order.id)}
        AND status IN ('created','pending','failed','cancelled')
      RETURNING id
    `;
    if (updated[0]) {
      await insertPaymentEventOnce(
        String(order.id),
        "payment.paid",
        { reference, amount: data.amount, currency: data.currency, status: data.status },
        `payment:${String(order.id)}:paid`,
      );
      await notifyPaymentPaid(String(order.id));
    }
  } else if (["failed","abandoned","reversed"].includes(data.status)) {
    await sql`
      UPDATE payment_orders
      SET status='failed',updated_at=now()
      WHERE id=${String(order.id)} AND status IN ('created','pending')
    `;
  }

  const refreshed = await sql`SELECT * FROM payment_orders WHERE id=${String(order.id)} LIMIT 1`;
  return {
    payment: mapPayment(refreshed[0] as Record<string, unknown>),
    bookingId: String(order.booking_id),
  };
}

export function validatePaystackWebhook(rawBody: string, signature: string | null) {
  const secret = paystackSecret();
  if (!secret || !signature) return false;
  const digest = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");
  const a = Buffer.from(digest);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}



async function markPaymentReleased(paymentOrderId: string, releasedAt = new Date()) {
  const sql = getSql();
  await sql`
    UPDATE payment_orders
    SET funds_status='released',updated_at=now()
    WHERE id=${paymentOrderId} AND status='paid'
  `;
  await sql`
    UPDATE payout_releases
    SET status='paid',released_at=${releasedAt},updated_at=now()
    WHERE payment_order_id=${paymentOrderId}
  `;
}

export async function releaseBookingPayment(bookingId: string, customerUserId: string) {
  if (!isPaystackConfigured()) throw new Error("PAYSTACK_NOT_CONFIGURED");
  if (!isPayoutReleaseEnabled()) throw new Error("LIVE_PAYOUTS_DISABLED");

  const sql = getSql();
  const bookingRows = await sql`
    SELECT id,total,vendor_owner_clerk_user_id,customer_clerk_user_id,service_summary,settlement_mode
    FROM bookings
    WHERE id=${bookingId}
      AND customer_clerk_user_id=${customerUserId}
    LIMIT 1
  `;
  const booking = bookingRows[0];
  if (!booking) throw new Error("BOOKING_NOT_FOUND");
  if (booking.settlement_mode === "direct") throw new Error("CUSTOMER_RELEASE_NOT_REQUIRED");

  const paidTotalRows = await sql`
    SELECT COALESCE(SUM(amount),0) AS paid
    FROM payment_orders
    WHERE booking_id=${bookingId} AND status='paid'
  `;
  if (money(paidTotalRows[0]?.paid) < money(booking.total)) {
    throw new Error("BOOKING_BALANCE_OUTSTANDING");
  }

  const payoutRows = await sql`
    SELECT recipient_code,status
    FROM vendor_payout_profiles
    WHERE vendor_owner_clerk_user_id=${String(booking.vendor_owner_clerk_user_id)}
    LIMIT 1
  `;
  const payoutProfile = payoutRows[0];
  if (!payoutProfile || String(payoutProfile.status) !== "verified" || !payoutProfile.recipient_code) {
    throw new Error("PAYOUT_ACCOUNT_REQUIRED");
  }

  const disputedRows = await sql`
    SELECT id FROM payment_orders
    WHERE booking_id=${bookingId} AND status='paid' AND funds_status='disputed'
    LIMIT 1
  `;
  if (disputedRows[0]) throw new Error("PAYOUT_DISPUTED");

  const paymentRows = await sql`
    SELECT *
    FROM payment_orders
    WHERE booking_id=${bookingId}
      AND status='paid'
      AND funds_status IN ('held','releasable')
      AND settlement_mode='legacy_hold'
    ORDER BY provider_paid_at ASC NULLS LAST, created_at ASC
  `;
  if (paymentRows.length === 0) {
    const releasedRows = await sql`
      SELECT id FROM payment_orders
      WHERE booking_id=${bookingId} AND status='paid' AND funds_status='released'
      LIMIT 1
    `;
    if (releasedRows[0]) throw new Error("PAYOUT_ALREADY_RELEASED");
    throw new Error("PAYMENT_NOT_READY_FOR_RELEASE");
  }

  const results: Array<{ paymentOrderId: string; status: string; reference: string }> = [];

  for (const paymentRow of paymentRows) {
    const paymentOrderId = String(paymentRow.id);
    const existingRows = await sql`
      SELECT * FROM payout_releases
      WHERE payment_order_id=${paymentOrderId}
      LIMIT 1
    `;
    const existing = existingRows[0];

    if (existing && ["paid","processing","queued"].includes(String(existing.status))) {
      results.push({
        paymentOrderId,
        status: String(existing.status),
        reference: String(existing.provider_transfer_reference ?? ""),
      });
      continue;
    }

    const releaseId = existing ? String(existing.id) : crypto.randomUUID();
    const simulatePayout = isPayoutSimulationEnabled();
    const existingReference = existing?.provider_transfer_reference
      ? String(existing.provider_transfer_reference)
      : "";
    const transferReference = simulatePayout
      ? "smitten_sim_" + crypto.randomUUID().replace(/-/g, "")
      : existingReference || ("smitten_rel_" + crypto.randomUUID().replace(/-/g, ""));
    const amount = money(paymentRow.amount);

    if (existing) {
      await sql`
        UPDATE payout_releases
        SET status='queued',
            amount=${amount},
            provider_transfer_reference=${transferReference},
            provider_transfer_code=NULL,
            released_at=NULL,
            updated_at=now()
        WHERE id=${releaseId}
      `;
    } else {
      await sql`
        INSERT INTO payout_releases(
          id,payment_order_id,vendor_owner_clerk_user_id,amount,currency_code,status,provider_transfer_reference,created_at,updated_at
        ) VALUES(
          ${releaseId},${paymentOrderId},${String(booking.vendor_owner_clerk_user_id)},${amount},'NGN','queued',${transferReference},now(),now()
        )
      `;
    }

    await sql`
      UPDATE payment_orders
      SET funds_status='releasable',updated_at=now()
      WHERE id=${paymentOrderId} AND status='paid' AND funds_status='held'
    `;

    if (simulatePayout) {
      const releasedAt = new Date();

      await sql`
        UPDATE payout_releases
        SET status='paid',
            provider_transfer_reference=${transferReference},
            provider_transfer_code=NULL,
            released_at=${releasedAt},
            updated_at=now()
        WHERE id=${releaseId}
      `;

      await insertPaymentEventOnce(
        paymentOrderId,
        "payout.simulated",
        {
          reference: transferReference,
          mode: "test",
          simulated: true,
          amount,
          currency: "NGN",
        },
        `payout:${releaseId}:simulated`,
      );

      await markPaymentReleased(paymentOrderId, releasedAt);
      await notifyPayoutReleased(paymentOrderId, true);
      results.push({ paymentOrderId, status: "simulated", reference: transferReference });
      continue;
    }

    let response: PaystackTransferResponse;
    try {
      response = await paystackRequest<PaystackTransferResponse>("/transfer", {
        method: "POST",
        body: JSON.stringify({
          source: "balance",
          amount: Math.round(amount * 100),
          recipient: String(payoutProfile.recipient_code),
          reference: transferReference,
          reason: `Smitten payout for ${String(booking.service_summary)}`,
          currency: "NGN",
        }),
      });
    } catch (error) {
      await sql`
        UPDATE payout_releases
        SET status='failed',updated_at=now()
        WHERE id=${releaseId}
      `;
      throw error;
    }

    const data = response.data;
    if (
      !response.status ||
      !data ||
      data.reference !== transferReference ||
      Number(data.amount) !== Math.round(amount * 100) ||
      String(data.currency).toUpperCase() !== "NGN"
    ) {
      await sql`
        UPDATE payout_releases
        SET status='failed',updated_at=now()
        WHERE id=${releaseId}
      `;
      throw new Error("PAYOUT_TRANSFER_MISMATCH");
    }

    const transferStatus = String(data.status || "").toLowerCase();
    const transferCode = data.transfer_code ? String(data.transfer_code) : null;

    await sql`
      UPDATE payout_releases
      SET status=${transferStatus === "success" ? "paid" : "processing"},
          provider_transfer_code=${transferCode},
          released_at=${transferStatus === "success" ? new Date(data.transferred_at || Date.now()) : null},
          updated_at=now()
      WHERE id=${releaseId}
    `;

    await insertPaymentEventOnce(
      paymentOrderId,
      "payout.initiated",
      {
        reference: transferReference,
        transferCode,
        status: transferStatus,
        amount: data.amount,
        currency: data.currency,
      },
      `payout:${releaseId}:initiated`,
    );

    if (transferStatus === "success") {
      await markPaymentReleased(paymentOrderId, new Date(data.transferred_at || Date.now()));
      await notifyPayoutReleased(paymentOrderId, false);
    } else if (transferStatus !== "otp") {
      await notifyPayoutProcessing(paymentOrderId);
    }

    results.push({ paymentOrderId, status: transferStatus, reference: transferReference });

    if (transferStatus === "otp") {
      throw new Error("PAYOUT_OTP_REQUIRED");
    }
  }

  return { bookingId, releases: results };
}

export async function reconcilePaystackTransferEvent(
  eventType: "transfer.success" | "transfer.failed" | "transfer.reversed",
  data: {
    reference?: string;
    amount?: number;
    currency?: string;
    transfer_code?: string | null;
    transferred_at?: string | null;
  },
) {
  const reference = data.reference?.trim();
  if (!reference) throw new Error("TRANSFER_REFERENCE_MISSING");

  const sql = getSql();
  const releaseRows = await sql`
    SELECT pr.*,p.amount AS payment_amount,p.status AS payment_status
    FROM payout_releases pr
    JOIN payment_orders p ON p.id=pr.payment_order_id
    WHERE pr.provider_transfer_reference=${reference}
    LIMIT 1
  `;
  const release = releaseRows[0];
  if (!release) throw new Error("PAYOUT_RELEASE_NOT_FOUND");

  if (data.currency && String(data.currency).toUpperCase() !== "NGN") {
    throw new Error("PAYOUT_TRANSFER_MISMATCH");
  }
  if (typeof data.amount === "number" && Number(data.amount) !== Math.round(money(release.amount) * 100)) {
    throw new Error("PAYOUT_TRANSFER_MISMATCH");
  }

  const paymentOrderId = String(release.payment_order_id);
  const previousStatus = String(release.status);

  if (eventType === "transfer.success") {
    if (previousStatus !== "paid") {
      await markPaymentReleased(
        paymentOrderId,
        data.transferred_at ? new Date(data.transferred_at) : new Date(),
      );
    }
    await notifyPayoutReleased(paymentOrderId, false);
  } else {
    await sql`
      UPDATE payout_releases
      SET status='failed',
          provider_transfer_code=COALESCE(${data.transfer_code ?? null},provider_transfer_code),
          updated_at=now()
      WHERE id=${String(release.id)}
    `;
    await sql`
      UPDATE payment_orders
      SET funds_status='releasable',updated_at=now()
      WHERE id=${paymentOrderId} AND status='paid'
    `;
    await notifyPayoutFailed(paymentOrderId, eventType === "transfer.reversed");
  }

  if (
    previousStatus !== (eventType === "transfer.success" ? "paid" : "failed") ||
    eventType === "transfer.reversed"
  ) {
    await insertPaymentEventOnce(
      paymentOrderId,
      eventType === "transfer.success" ? "payout.released" : eventType === "transfer.reversed" ? "payout.reversed" : "payout.failed",
      data as Record<string, unknown>,
      `paystack:${eventType}:${reference}`,
    );
  }

  return { paymentOrderId, reference, eventType };
}



export async function openPaymentDispute(bookingId: string, customerUserId: string, reason: string) {
  const sql = getSql();
  const normalizedReason = reason.trim();
  if (normalizedReason.length < 10) throw new Error("DISPUTE_REASON_REQUIRED");

  const rows = await sql`
    SELECT p.*
    FROM payment_orders p
    JOIN bookings b ON b.id=p.booking_id
    WHERE p.booking_id=${bookingId}
      AND b.customer_clerk_user_id=${customerUserId}
      AND p.status='paid'
    ORDER BY p.provider_paid_at DESC NULLS LAST,p.created_at DESC
    LIMIT 1
  `;
  const payment = rows[0];
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");
  const directSettlement = payment.settlement_mode === "direct";
  if (String(payment.funds_status) === "released") throw new Error("PAYOUT_ALREADY_RELEASED");
  if (String(payment.funds_status) === "refunded") throw new Error("PAYMENT_ALREADY_REFUNDED");

  const releaseRows = await sql`
    SELECT status FROM payout_releases
    WHERE payment_order_id=${String(payment.id)}
      AND status IN ('queued','processing','paid')
    LIMIT 1
  `;
  if (releaseRows[0] && !directSettlement) throw new Error("PAYOUT_ALREADY_STARTED");

  const existing = await sql`
    SELECT id FROM payment_cases
    WHERE payment_order_id=${String(payment.id)}
      AND case_type='dispute'
      AND status='open'
    LIMIT 1
  `;
  if (existing[0]) throw new Error("DISPUTE_ALREADY_OPEN");

  const caseId = crypto.randomUUID();
  await sql`
    INSERT INTO payment_cases(
      id,payment_order_id,booking_id,case_type,status,opened_by_clerk_user_id,reason,created_at,updated_at
    ) VALUES(
      ${caseId},${String(payment.id)},${bookingId},'dispute','open',${customerUserId},${normalizedReason},now(),now()
    )
  `;
  if (!directSettlement) await sql`
    UPDATE payment_orders
    SET funds_status='disputed',updated_at=now()
    WHERE id=${String(payment.id)} AND status='paid'
  `;
  await insertPaymentEventOnce(
    String(payment.id),
    "dispute.opened",
    { caseId, reason: normalizedReason },
    `dispute:${caseId}:opened`,
  );
  await notifyDisputeOpened(String(payment.id), normalizedReason);

  return { caseId, bookingId };
}

export type AdminFinancePaymentView = AccountPaymentView & {
  caseId: string | null;
  caseType: "dispute" | "refund" | null;
  caseStatus: string | null;
  caseReason: string | null;
  reconciliationResult: ReconciliationResult | null;
  providerStatus: string | null;
  reconciliationNote: string | null;
  reconciledAt: string | null;
};

export async function listAdminFinancePayments(): Promise<AdminFinancePaymentView[]> {
  await expireStalePaymentAttempts();
  const rows = await getSql()`
    SELECT
      p.*,
      b.service_summary,
      b.wedding_date,
      b.wedding_location,
      mv.business_name AS vendor_name,
      COALESCE(e.contact_name,customer.full_name) AS customer_name,
      pc.id AS case_id,
      pc.case_type,
      pc.status AS case_status,
      pc.reason AS case_reason,
      prc.result AS reconciliation_result,
      prc.provider_status AS reconciliation_provider_status,
      prc.note AS reconciliation_note,
      prc.created_at AS reconciled_at
    FROM payment_orders p
    JOIN bookings b ON b.id=p.booking_id
    JOIN marketplace_vendors mv ON mv.id=b.vendor_id
    JOIN enquiries e ON e.id=b.enquiry_id
    JOIN smitten_users customer ON customer.clerk_user_id=b.customer_clerk_user_id
    LEFT JOIN LATERAL (
      SELECT id,case_type,status,reason
      FROM payment_cases
      WHERE payment_order_id=p.id
      ORDER BY created_at DESC
      LIMIT 1
    ) pc ON true
    LEFT JOIN LATERAL (
      SELECT result,provider_status,note,created_at
      FROM payment_reconciliations
      WHERE payment_order_id=p.id
      ORDER BY created_at DESC
      LIMIT 1
    ) prc ON true
    ORDER BY
      CASE
        WHEN pc.status IN ('open','processing','needs_attention') THEN 0
        WHEN prc.result='needs_attention' THEN 1
        WHEN p.status IN ('pending','failed','cancelled') THEN 2
        ELSE 3
      END,
      p.created_at DESC
    LIMIT 200
  `;

  return rows.map((row) => ({
    ...mapPayment(row as Record<string, unknown>),
    vendorName: String(row.vendor_name),
    customerName: String(row.customer_name),
    serviceSummary: String(row.service_summary),
    weddingDate: row.wedding_date ? String(row.wedding_date).slice(0,10) : null,
    weddingLocation: String(row.wedding_location),
    caseId: row.case_id ? String(row.case_id) : null,
    caseType: row.case_type ? String(row.case_type) as "dispute" | "refund" : null,
    caseStatus: row.case_status ? String(row.case_status) : null,
    caseReason: row.case_reason ? String(row.case_reason) : null,
    reconciliationResult: row.reconciliation_result ? String(row.reconciliation_result) as ReconciliationResult : null,
    providerStatus: row.reconciliation_provider_status ? String(row.reconciliation_provider_status) : null,
    reconciliationNote: row.reconciliation_note ? String(row.reconciliation_note) : null,
    reconciledAt: iso(row.reconciled_at),
  }));
}

export async function reconcileAdminPayment(paymentOrderId: string, adminUserId: string) {
  if (!isPaystackConfigured()) throw new Error("PAYSTACK_NOT_CONFIGURED");

  const sql = getSql();
  const rows = await sql`SELECT * FROM payment_orders WHERE id=${paymentOrderId} LIMIT 1`;
  const order = rows[0];
  if (!order) throw new Error("PAYMENT_NOT_FOUND");

  const localStatusBefore = String(order.status);
  const localFundsStatusBefore = String(order.funds_status);
  const reference = String(order.provider_reference);
  const response = await paystackRequest<PaystackVerifyResponse>(
    `/transaction/verify/${encodeURIComponent(reference)}`,
    { method: "GET" },
  );
  const data = response.data;
  if (!response.status || !data) throw new Error("PAYSTACK_VERIFY_FAILED");

  const expectedKobo = Math.round(money(order.amount) * 100);
  const referenceMatches = data.reference === reference;
  const currencyMatches = String(data.currency).toUpperCase() === "NGN";
  const amountMatches = Number(data.amount) === expectedKobo;
  const settlementMatches = order.settlement_mode !== "direct"
    || Boolean(order.vendor_subaccount_code && data.subaccount?.subaccount_code === order.vendor_subaccount_code);

  let result: ReconciliationResult = "matched";
  let note = "Smitten and Paystack agree on this transaction.";
  const providerStatus = String(data.status || "unknown").toLowerCase();

  if (!referenceMatches || !currencyMatches || !amountMatches || !settlementMatches) {
    result = "needs_attention";
    note = "Paystack returned transaction details that do not match the Smitten payment record. No automatic changes were made.";
  } else if (providerStatus === "success") {
    if (["created","pending","failed","cancelled"].includes(localStatusBefore) && localFundsStatusBefore === "not_received") {
      const paidAt = data.paid_at ? new Date(data.paid_at) : new Date();
      const updated = await sql`
        UPDATE payment_orders
        SET status='paid',funds_status=${order.settlement_mode === "direct" ? "provider_managed" : "held"},provider_paid_at=${paidAt},updated_at=now()
        WHERE id=${paymentOrderId}
          AND status IN ('created','pending','failed','cancelled')
          AND funds_status='not_received'
        RETURNING id
      `;
      if (updated[0]) {
        result = "repaired";
        note = order.settlement_mode === "direct"
          ? "Paystack confirms payment succeeded. Settlement is handled by Paystack without customer release."
          : "Paystack confirms payment succeeded. Smitten was repaired to paid / held.";
        await insertPaymentEventOnce(
          paymentOrderId,
          "payment.reconciled_paid",
          { reference, providerStatus, adminUserId },
          `reconcile:${paymentOrderId}:paid`,
        );
        await notifyPaymentPaid(paymentOrderId);
      }
    } else if (localStatusBefore === "refunded" && localFundsStatusBefore === "refunded") {
      note = "The original Paystack charge is successful and Smitten records the later refund separately.";
    } else if (localStatusBefore !== "paid") {
      result = "needs_attention";
      note = "Paystack confirms the charge succeeded, but the current Smitten money state is not safe to change automatically.";
    }
  } else if (["failed","abandoned","reversed"].includes(providerStatus)) {
    if (["created","pending"].includes(localStatusBefore) && localFundsStatusBefore === "not_received") {
      await sql`
        UPDATE payment_orders
        SET status='failed',updated_at=now()
        WHERE id=${paymentOrderId} AND status IN ('created','pending')
      `;
      result = "repaired";
      note = `Paystack reports ${providerStatus}. Smitten was updated to failed.`;
    } else if (localStatusBefore === "paid" || localStatusBefore === "refunded") {
      result = "needs_attention";
      note = `Paystack reports ${providerStatus}, but Smitten records received funds. Manual finance review is required.`;
    } else {
      note = `Paystack reports ${providerStatus}, consistent with the current Smitten payment state.`;
    }
  } else {
    if (localStatusBefore === "paid" || localStatusBefore === "refunded") {
      result = "needs_attention";
      note = `Paystack reports ${providerStatus}, while Smitten records the payment as ${localStatusBefore}. No automatic change was made.`;
    } else {
      note = `Paystack currently reports ${providerStatus}. No Smitten state change was needed.`;
    }
  }

  const reconciliationId = crypto.randomUUID();
  await sql`
    INSERT INTO payment_reconciliations(
      id,payment_order_id,checked_by_clerk_user_id,result,
      local_status_before,local_funds_status_before,provider_status,
      provider_amount,provider_currency,note,provider_payload,created_at
    ) VALUES(
      ${reconciliationId},${paymentOrderId},${adminUserId},${result},
      ${localStatusBefore},${localFundsStatusBefore},${providerStatus},
      ${Number(data.amount) / 100},${String(data.currency || "")},${note},
      ${JSON.stringify(data)}::jsonb,now()
    )
  `;

  await insertPaymentEventOnce(
    paymentOrderId,
    "payment.reconciliation_checked",
    { reconciliationId, result, providerStatus, note, adminUserId },
    `reconciliation:${reconciliationId}`,
  );

  const refreshed = await sql`SELECT * FROM payment_orders WHERE id=${paymentOrderId} LIMIT 1`;
  return {
    payment: mapPayment(refreshed[0] as Record<string, unknown>),
    reconciliation: {
      id: reconciliationId,
      result,
      providerStatus,
      note,
      checkedAt: new Date().toISOString(),
    },
  };
}

export async function resolvePaymentDispute(paymentOrderId: string, adminUserId: string) {
  const sql = getSql();

  const caseRows = await sql`
    SELECT * FROM payment_cases
    WHERE payment_order_id=${paymentOrderId}
      AND case_type='dispute'
      AND status='open'
    ORDER BY created_at DESC
    LIMIT 1
  `;
  const activeCase = caseRows[0];
  if (!activeCase) throw new Error("DISPUTE_NOT_FOUND");

  const paymentRows = await sql`SELECT * FROM payment_orders WHERE id=${paymentOrderId} LIMIT 1`;
  const payment = paymentRows[0];
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");
  if (String(payment.funds_status) === "released") throw new Error("PAYOUT_ALREADY_RELEASED");

  await sql`
    UPDATE payment_cases
    SET status='resolved',resolved_by_clerk_user_id=${adminUserId},resolved_at=now(),updated_at=now()
    WHERE id=${String(activeCase.id)}
  `;
  await sql`
    UPDATE payment_orders
    SET funds_status='held',updated_at=now()
    WHERE id=${paymentOrderId} AND status='paid' AND funds_status='disputed' AND settlement_mode='legacy_hold'
  `;
  await insertPaymentEventOnce(
    paymentOrderId,
    "dispute.resolved",
    { caseId: String(activeCase.id), adminUserId },
    `dispute:${String(activeCase.id)}:resolved`,
  );
  await notifyDisputeResolved(paymentOrderId);

  return { paymentOrderId, caseId: String(activeCase.id) };
}

export async function initiatePaymentRefund(paymentOrderId: string, adminUserId: string, reason: string) {
  if (!isPaystackConfigured()) throw new Error("PAYSTACK_NOT_CONFIGURED");
  if (!isRefundEnabled()) throw new Error("LIVE_REFUNDS_DISABLED");

  const sql = getSql();
  const paymentRows = await sql`SELECT * FROM payment_orders WHERE id=${paymentOrderId} LIMIT 1`;
  const payment = paymentRows[0];
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");
  // Direct settlements may already have reached the vendor. A refund must be
  // agreed with the vendor and reconciled with Paystack, not debited blindly.
  if (payment.settlement_mode === "direct") throw new Error("DIRECT_REFUND_REQUIRES_REVIEW");
  if (String(payment.status) !== "paid") throw new Error("PAYMENT_NOT_REFUNDABLE");
  if (String(payment.funds_status) === "released") throw new Error("PAYOUT_ALREADY_RELEASED");
  if (String(payment.funds_status) === "refunded") throw new Error("PAYMENT_ALREADY_REFUNDED");

  const releaseRows = await sql`
    SELECT status FROM payout_releases
    WHERE payment_order_id=${paymentOrderId}
      AND status IN ('queued','processing','paid')
    LIMIT 1
  `;
  if (releaseRows[0]) throw new Error("PAYOUT_ALREADY_STARTED");

  const activeRefund = await sql`
    SELECT id,status FROM payment_cases
    WHERE payment_order_id=${paymentOrderId}
      AND case_type='refund'
      AND status IN ('open','processing','needs_attention')
    LIMIT 1
  `;
  if (activeRefund[0]) throw new Error("REFUND_ALREADY_IN_PROGRESS");

  const caseId = crypto.randomUUID();
  const normalizedReason = reason.trim() || "Refund approved by Smitten support";
  await sql`
    INSERT INTO payment_cases(
      id,payment_order_id,booking_id,case_type,status,opened_by_clerk_user_id,reason,amount,created_at,updated_at
    ) VALUES(
      ${caseId},${paymentOrderId},${String(payment.booking_id)},'refund','processing',${adminUserId},${normalizedReason},${money(payment.amount)},now(),now()
    )
  `;
  await sql`UPDATE payment_orders SET funds_status='disputed',updated_at=now() WHERE id=${paymentOrderId}`;

  let response: PaystackRefundResponse;
  try {
    response = await paystackRequest<PaystackRefundResponse>("/refund", {
      method: "POST",
      body: JSON.stringify({
        transaction: String(payment.provider_reference),
        amount: Math.round(money(payment.amount) * 100),
        currency: "NGN",
        customer_note: "Refund from Smitten",
        merchant_note: normalizedReason,
      }),
    });
  } catch (error) {
    await sql`UPDATE payment_cases SET status='failed',updated_at=now() WHERE id=${caseId}`;
    await sql`UPDATE payment_orders SET funds_status='held',updated_at=now() WHERE id=${paymentOrderId} AND status='paid'`;
    throw error;
  }

  const refundStatus = String(response.data?.status ?? "processing").toLowerCase();
  const refundRef = response.data?.refund_reference
    ? String(response.data.refund_reference)
    : response.data?.id
      ? String(response.data.id)
      : null;

  await sql`
    UPDATE payment_cases
    SET status=${refundStatus === "processed" ? "processed" : refundStatus === "failed" ? "failed" : refundStatus === "needs-attention" ? "needs_attention" : "processing"},
        provider_reference=${refundRef},
        updated_at=now()
    WHERE id=${caseId}
  `;

  if (refundStatus === "processed") {
    await sql`
      UPDATE payment_orders
      SET status='refunded',funds_status='refunded',updated_at=now()
      WHERE id=${paymentOrderId}
    `;
  }

  await insertPaymentEventOnce(
    paymentOrderId,
    "refund.initiated",
    { caseId, status: refundStatus, refundReference: refundRef, reason: normalizedReason },
    `refund:${caseId}:initiated`,
  );

  await notifyRefundStatus(
    paymentOrderId,
    refundStatus === "processed"
      ? "processed"
      : refundStatus === "failed"
        ? "failed"
        : refundStatus === "needs-attention"
          ? "needs_attention"
          : "processing",
  );

  return { paymentOrderId, caseId, status: refundStatus };
}

export async function reconcilePaystackRefundEvent(
  eventType: "refund.pending" | "refund.processing" | "refund.needs-attention" | "refund.failed" | "refund.processed",
  data: {
    transaction_reference?: string;
    refund_reference?: string | null;
    id?: number;
    amount?: string | number;
    currency?: string;
    status?: string;
  },
) {
  const transactionReference = data.transaction_reference?.trim();
  if (!transactionReference) throw new Error("REFUND_TRANSACTION_REFERENCE_MISSING");

  const sql = getSql();
  const paymentRows = await sql`
    SELECT * FROM payment_orders
    WHERE provider_reference=${transactionReference}
    LIMIT 1
  `;
  const payment = paymentRows[0];
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");

  const caseRows = await sql`
    SELECT * FROM payment_cases
    WHERE payment_order_id=${String(payment.id)}
      AND case_type='refund'
    ORDER BY created_at DESC
    LIMIT 1
  `;
  const refundCase = caseRows[0];
  if (!refundCase) throw new Error("REFUND_CASE_NOT_FOUND");

  const nextStatus =
    eventType === "refund.processed" ? "processed" :
    eventType === "refund.failed" ? "failed" :
    eventType === "refund.needs-attention" ? "needs_attention" :
    "processing";

  await sql`
    UPDATE payment_cases
    SET status=${nextStatus},
        provider_reference=COALESCE(${data.refund_reference ?? (data.id ? String(data.id) : null)},provider_reference),
        updated_at=now(),
        resolved_at=${nextStatus === "processed" || nextStatus === "failed" ? new Date() : null}
    WHERE id=${String(refundCase.id)}
  `;

  if (nextStatus === "processed") {
    await sql`
      UPDATE payment_orders
      SET status='refunded',funds_status='refunded',updated_at=now()
      WHERE id=${String(payment.id)}
    `;
  } else if (nextStatus === "failed") {
    await sql`
      UPDATE payment_orders
      SET funds_status='held',updated_at=now()
      WHERE id=${String(payment.id)} AND status='paid'
    `;
  } else {
    await sql`
      UPDATE payment_orders
      SET funds_status='disputed',updated_at=now()
      WHERE id=${String(payment.id)} AND status='paid'
    `;
  }

  await insertPaymentEventOnce(
    String(payment.id),
    eventType,
    data as Record<string, unknown>,
    `paystack:${eventType}:${transactionReference}`,
  );

  await notifyRefundStatus(
    String(payment.id),
    nextStatus as "processing" | "needs_attention" | "processed" | "failed",
  );

  return { paymentOrderId: String(payment.id), status: nextStatus };
}


export type PaymentReceiptData = {
  paymentId: string;
  bookingId: string;
  providerReference: string;
  purpose: "full" | "deposit" | "balance";
  amount: number;
  currencyCode: "NGN";
  status: PaymentStatus;
  paidAt: string;
  bookingTotal: number;
  paidAfterThisPayment: number;
  remainingAfterThisPayment: number;
  serviceSummary: string;
  vendorName: string;
  customerName: string;
  weddingDate: string | null;
  weddingLocation: string;
};

export async function getPaymentReceiptData(
  paymentId: string,
  userId: string,
  role: "couple" | "vendor" | "admin",
): Promise<PaymentReceiptData | null> {
  const sql = getSql();

  const rows = await sql`
    SELECT
      p.*,
      b.total AS booking_total,
      b.service_summary,
      b.wedding_date,
      b.wedding_location,
      b.customer_clerk_user_id,
      b.vendor_owner_clerk_user_id,
      mv.business_name AS vendor_name,
      COALESCE(e.contact_name,customer.full_name) AS customer_name
    FROM payment_orders p
    JOIN bookings b ON b.id=p.booking_id
    JOIN marketplace_vendors mv ON mv.id=b.vendor_id
    JOIN enquiries e ON e.id=b.enquiry_id
    JOIN smitten_users customer ON customer.clerk_user_id=b.customer_clerk_user_id
    WHERE p.id=${paymentId}
      AND (
        ${role}='admin'
        OR (${role}='couple' AND b.customer_clerk_user_id=${userId})
        OR (${role}='vendor' AND b.vendor_owner_clerk_user_id=${userId})
      )
    LIMIT 1
  `;
  const payment = rows[0];
  if (!payment || !["paid","refunded"].includes(String(payment.status))) return null;

  const paidAt = iso(payment.provider_paid_at);
  if (!paidAt) return null;

  const paidRows = await sql`
    SELECT COALESCE(SUM(amount),0) AS paid
    FROM payment_orders
    WHERE booking_id=${String(payment.booking_id)}
      AND status IN ('paid','refunded')
      AND (
        provider_paid_at < ${new Date(paidAt)}
        OR (provider_paid_at = ${new Date(paidAt)} AND created_at <= ${new Date(String(payment.created_at))})
      )
  `;
  const bookingTotal = money(payment.booking_total);
  const paidAfterThisPayment = money(paidRows[0]?.paid);

  return {
    paymentId: String(payment.id),
    bookingId: String(payment.booking_id),
    providerReference: String(payment.provider_reference),
    purpose: String(payment.purpose) as PaymentReceiptData["purpose"],
    amount: money(payment.amount),
    currencyCode: "NGN",
    status: String(payment.status) as PaymentStatus,
    paidAt,
    bookingTotal,
    paidAfterThisPayment,
    remainingAfterThisPayment: Math.max(0, bookingTotal - paidAfterThisPayment),
    serviceSummary: String(payment.service_summary),
    vendorName: String(payment.vendor_name),
    customerName: String(payment.customer_name),
    weddingDate: payment.wedding_date ? String(payment.wedding_date).slice(0,10) : null,
    weddingLocation: String(payment.wedding_location),
  };
}


export async function listAccountPayments(
  userId: string,
  role: "couple" | "vendor" | "admin",
): Promise<AccountPaymentView[]> {
  await expireStalePaymentAttempts();
  const rows = await getSql()`
    SELECT
      p.*,
      b.service_summary,
      b.wedding_date,
      b.wedding_location,
      mv.business_name AS vendor_name,
      COALESCE(e.contact_name, customer.full_name) AS customer_name
    FROM payment_orders p
    JOIN bookings b ON b.id=p.booking_id
    JOIN marketplace_vendors mv ON mv.id=b.vendor_id
    JOIN enquiries e ON e.id=b.enquiry_id
    JOIN smitten_users customer ON customer.clerk_user_id=b.customer_clerk_user_id
    WHERE p.status<>'cancelled'
      AND (
        (${role}='couple' AND p.customer_clerk_user_id=${userId})
        OR
        (${role}<>'couple' AND p.vendor_owner_clerk_user_id=${userId})
      )
    ORDER BY p.created_at DESC
  `;

  return rows.map((row) => ({
    ...mapPayment(row as Record<string, unknown>),
    vendorName: String(row.vendor_name),
    customerName: String(row.customer_name),
    serviceSummary: String(row.service_summary),
    weddingDate: row.wedding_date ? String(row.wedding_date).slice(0, 10) : null,
    weddingLocation: String(row.wedding_location),
  }));
}


export async function listPaystackBanks(): Promise<PaystackBank[]> {
  if (!isPaystackConfigured()) throw new Error("PAYSTACK_NOT_CONFIGURED");
  const response = await paystackRequest<{
    status: boolean;
    data?: Array<{ name?: string; code?: string; active?: boolean; currency?: string; country?: string }>;
  }>("/bank?country=nigeria&currency=NGN&perPage=100", { method: "GET" });

  return (response.data ?? [])
    .filter((bank) => bank.active !== false && bank.name && bank.code)
    .map((bank) => ({ name: String(bank.name), code: String(bank.code) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getVendorPayoutProfile(vendorUserId: string): Promise<VendorPayoutProfileView> {
  const rows = await getSql()`
    SELECT provider,recipient_code,subaccount_code,provider_mode,account_name,bank_name,account_last4,status
    FROM vendor_payout_profiles
    WHERE vendor_owner_clerk_user_id=${vendorUserId}
    LIMIT 1
  `;
  const row = rows[0];
  return {
    provider: "paystack",
    recipientCode: row?.recipient_code ? String(row.recipient_code) : null,
    directSettlementReady: row?.status === "verified" && Boolean(row?.subaccount_code) && row?.provider_mode === paystackMode(),
    accountName: row?.account_name ? String(row.account_name) : null,
    bankName: row?.bank_name ? String(row.bank_name) : null,
    accountLast4: row?.account_last4 ? String(row.account_last4) : null,
    status: row ? String(row.status) as VendorPayoutProfileView["status"] : "unconfigured",
    providerConfigured: isPaystackConfigured(),
  };
}

export async function configureVendorPayoutProfile(
  vendorUserId: string,
  input: { bankCode: string; bankName: string; accountNumber: string },
) {
  if (!isPaystackConfigured()) throw new Error("PAYSTACK_NOT_CONFIGURED");

  const accountNumber = input.accountNumber.replace(/\s+/g, "");
  if (!/^\d{10}$/.test(accountNumber)) throw new Error("INVALID_ACCOUNT_NUMBER");

  const sql = getSql();
  const [currentProfile] = await sql`SELECT recipient_code FROM vendor_payout_profiles
    WHERE vendor_owner_clerk_user_id=${vendorUserId} LIMIT 1`;
  const vendorRows = await sql`
    SELECT business_name,contact_name
    FROM vendor_profiles
    WHERE clerk_user_id=${vendorUserId}
    LIMIT 1
  `;
  const vendor = vendorRows[0];
  if (!vendor) throw new Error("VENDOR_PROFILE_NOT_FOUND");

  const resolved = await paystackRequest<{
    status: boolean;
    data?: { account_number?: string; account_name?: string };
  }>(`/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(input.bankCode)}`, { method: "GET" });

  const accountName = resolved.data?.account_name?.trim();
  if (!accountName) throw new Error("ACCOUNT_RESOLUTION_FAILED");

  // Create an immutable destination for new checkouts. Existing orders keep
  // their original subaccount, including when the vendor changes their bank.
  const subaccount = await paystackRequest<{
    status: boolean;
    data?: { subaccount_code?: string; active?: boolean; currency?: string; domain?: string };
  }>("/subaccount", {
    method: "POST",
    body: JSON.stringify({
      business_name: String(vendor.business_name),
      settlement_bank: input.bankCode,
      account_number: accountNumber,
      percentage_charge: 0,
      description: "Smitten vendor settlement",
      metadata: JSON.stringify({ smitten_vendor_user_id: vendorUserId }),
    }),
  });
  const subaccountCode = subaccount.data?.subaccount_code;
  if (!subaccount.status || !subaccountCode || subaccount.data?.active === false
    || (subaccount.data?.domain && subaccount.data.domain !== paystackMode())) throw new Error("SUBACCOUNT_CREATION_FAILED");

  // Only legacy bookings still need transfer recipients. Never replace their
  // destination while switching a profile to Paystack's settlement flow.
  let recipientCode = currentProfile?.recipient_code ? String(currentProfile.recipient_code) : null;
  const [legacyBooking] = await sql`SELECT id FROM bookings WHERE vendor_owner_clerk_user_id=${vendorUserId}
    AND settlement_mode='legacy_hold' LIMIT 1`;
  if (legacyBooking && !recipientCode) {
    const recipient = await paystackRequest<{ status: boolean; data?: { recipient_code?: string } }>("/transferrecipient", {
      method: "POST",
      body: JSON.stringify({ type: "nuban", name: accountName, account_number: accountNumber, bank_code: input.bankCode, currency: "NGN" }),
    });
    if (!recipient.status || !recipient.data?.recipient_code) throw new Error("RECIPIENT_CREATION_FAILED");
    recipientCode = recipient.data.recipient_code;
  }
  await sql`
    INSERT INTO vendor_payout_profiles(
      vendor_owner_clerk_user_id,provider,recipient_code,subaccount_code,provider_mode,account_name,bank_name,account_last4,status,created_at,updated_at
    ) VALUES(
      ${vendorUserId},'paystack',${recipientCode},${subaccountCode},${paystackMode()},${accountName},${input.bankName},${accountNumber.slice(-4)},'verified',now(),now()
    )
    ON CONFLICT (vendor_owner_clerk_user_id) DO UPDATE SET
      subaccount_code=EXCLUDED.subaccount_code,provider_mode=EXCLUDED.provider_mode,
      recipient_code=EXCLUDED.recipient_code,account_name=EXCLUDED.account_name,
      bank_name=EXCLUDED.bank_name,account_last4=EXCLUDED.account_last4,status='verified',updated_at=now()
  `;

  return getVendorPayoutProfile(vendorUserId);
}

export async function removeVendorPayoutProfile(vendorUserId: string) {
  // Disconnect future checkouts locally. Do not deactivate provider accounts:
  // existing checkouts/settlements and historical protected payments still use them.
  await getSql()`UPDATE vendor_payout_profiles SET status='disabled',updated_at=now()
    WHERE vendor_owner_clerk_user_id=${vendorUserId}`;
  return getVendorPayoutProfile(vendorUserId);
}
