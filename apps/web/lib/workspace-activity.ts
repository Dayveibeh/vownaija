import { getSql } from "@/db";

export type ActivitySection = "quotes" | "bookings" | "payments";
export type ActivityCounts = Record<ActivitySection | "messages", number>;

// Every source is restricted by the authenticated customer ID. Read receipts
// record the observed version, so a later update becomes unread again.
const customerActivity = `
  SELECT 'quotes' AS section,id,updated_at AS version_at FROM quotes
  WHERE customer_clerk_user_id=$1 AND status='sent' AND viewed_at IS NULL
    AND (valid_until IS NULL OR valid_until>=CURRENT_DATE)
  UNION ALL
  SELECT 'bookings',id,updated_at FROM bookings WHERE customer_clerk_user_id=$1
  UNION ALL
  SELECT 'payments',id,updated_at FROM payment_orders WHERE customer_clerk_user_id=$1
`;

export async function getWorkspaceActivity(
  userId: string,
): Promise<ActivityCounts> {
  const rows = await getSql().query(
    `
    WITH activity AS (${customerActivity}), unread AS (
      SELECT a.section FROM activity a
      LEFT JOIN workspace_activity_reads r ON r.clerk_user_id=$1
        AND r.section=a.section AND r.entity_id=a.id
      WHERE r.seen_version_at IS NULL OR a.version_at>r.seen_version_at
    )
    SELECT
      (SELECT COUNT(*)::int FROM unread WHERE section='quotes') AS quotes,
      (SELECT COUNT(*)::int FROM unread WHERE section='bookings') AS bookings,
      (SELECT COUNT(*)::int FROM unread WHERE section='payments') AS payments,
      (SELECT COUNT(*)::int FROM messages m JOIN conversations c ON c.id=m.conversation_id
        WHERE c.customer_clerk_user_id=$1 AND m.sender_clerk_user_id<>$1
        AND m.created_at>COALESCE(c.customer_last_read_at,to_timestamp(0))) AS messages
  `,
    [userId],
  );
  const r = rows[0];
  return {
    quotes: Number(r.quotes),
    bookings: Number(r.bookings),
    payments: Number(r.payments),
    messages: Number(r.messages),
  };
}

export async function markWorkspaceActivityRead(
  userId: string,
  section: ActivitySection,
  through: string,
  id?: string,
) {
  await getSql().query(
    `
    WITH activity AS (${customerActivity})
    INSERT INTO workspace_activity_reads(clerk_user_id,section,entity_id,seen_version_at)
    SELECT $1,section,id,version_at FROM activity
    WHERE section=$2 AND version_at<=$3::timestamptz AND ($4::text IS NULL OR id=$4)
    ON CONFLICT (clerk_user_id,section,entity_id) DO UPDATE
    SET seen_version_at=GREATEST(workspace_activity_reads.seen_version_at,EXCLUDED.seen_version_at)
  `,
    [userId, section, through, id ?? null],
  );
}
