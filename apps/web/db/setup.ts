import { getSql } from "./index";

// Run before serving traffic. Keep schema work out of request handlers.
export async function setupDatabaseSchema() {
  const sql = getSql();
  await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(1936554356)`,
    sql`
        CREATE TABLE IF NOT EXISTS smitten_users (
          clerk_user_id text PRIMARY KEY,
          email text NOT NULL UNIQUE,
          full_name text NOT NULL,
          role text NOT NULL CHECK (role IN ('couple', 'vendor', 'admin')),
          country_code text NOT NULL DEFAULT 'NG',
          currency_code text NOT NULL DEFAULT 'NGN',
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE smitten_users ADD COLUMN IF NOT EXISTS country_code text NOT NULL DEFAULT 'NG'`,
    sql`ALTER TABLE smitten_users ADD COLUMN IF NOT EXISTS currency_code text NOT NULL DEFAULT 'NGN'`,
    sql`ALTER TABLE smitten_users ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active' CHECK (account_status IN ('active','suspended','removed'))`,
    sql`ALTER TABLE smitten_users ADD COLUMN IF NOT EXISTS suspicious boolean NOT NULL DEFAULT false`,
    sql`ALTER TABLE smitten_users ADD COLUMN IF NOT EXISTS admin_revision integer NOT NULL DEFAULT 1`,
    sql`CREATE INDEX IF NOT EXISTS smitten_users_status_idx ON smitten_users(account_status)`,
    sql`ALTER TABLE smitten_users DROP CONSTRAINT IF EXISTS smitten_users_role_check`,
    sql`ALTER TABLE smitten_users ADD CONSTRAINT smitten_users_role_check CHECK (role IN ('couple', 'vendor', 'admin'))`,
    sql`
        CREATE TABLE IF NOT EXISTS customer_profiles (
          clerk_user_id text PRIMARY KEY REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
          wedding_date date,
          wedding_location text,
          wedding_state text,
          wedding_type text,
          guest_count text,
          budget_band text,
          budget_ceiling numeric(14, 2),
          currency_code text NOT NULL DEFAULT 'NGN',
          wedding_style text,
          required_services jsonb NOT NULL DEFAULT '[]'::jsonb,
          onboarding_complete boolean NOT NULL DEFAULT false,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`CREATE TABLE IF NOT EXISTS customer_budget_items (
      id text PRIMARY KEY, clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
      title text NOT NULL, amount numeric(14,2) NOT NULL CHECK (amount >= 0),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    sql`CREATE INDEX IF NOT EXISTS customer_budget_items_user_idx ON customer_budget_items(clerk_user_id)`,
    sql`CREATE TABLE IF NOT EXISTS customer_checklist_items (
      id text PRIMARY KEY, clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
      title text NOT NULL, due_date date, completed boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    sql`CREATE INDEX IF NOT EXISTS customer_checklist_items_user_idx ON customer_checklist_items(clerk_user_id)`,
    sql`
        CREATE TABLE IF NOT EXISTS vendor_profiles (
          clerk_user_id text PRIMARY KEY REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
          business_name text NOT NULL,
          contact_name text NOT NULL,
          business_email text NOT NULL,
          phone text NOT NULL,
          years_in_business text NOT NULL,
          primary_service text NOT NULL,
          location text NOT NULL,
          state text,
          travel_distance text NOT NULL,
          starting_price numeric(14, 2),
          currency_code text NOT NULL DEFAULT 'NGN',
          instagram text,
          about text,
          onboarding_complete boolean NOT NULL DEFAULT true,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE vendor_profiles ADD COLUMN IF NOT EXISTS state text`,
    sql`ALTER TABLE vendor_profiles ADD COLUMN IF NOT EXISTS currency_code text NOT NULL DEFAULT 'NGN'`,
    sql`
        CREATE TABLE IF NOT EXISTS marketplace_vendors (
          id text PRIMARY KEY,
          business_name text NOT NULL,
          category text NOT NULL,
          location text NOT NULL,
          state text,
          starting_price numeric(14, 2) NOT NULL,
          currency_code text NOT NULL DEFAULT 'NGN',
          tier text NOT NULL,
          rating numeric(3, 2) NOT NULL,
          review_count integer NOT NULL DEFAULT 0,
          image_url text NOT NULL,
          styles jsonb NOT NULL DEFAULT '[]'::jsonb,
          match_reason text NOT NULL,
          active boolean NOT NULL DEFAULT true,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE marketplace_vendors ADD COLUMN IF NOT EXISTS owner_clerk_user_id text REFERENCES smitten_users(clerk_user_id) ON DELETE SET NULL`,
    sql`ALTER TABLE marketplace_vendors ADD COLUMN IF NOT EXISTS about text NOT NULL DEFAULT ''`,
    sql`ALTER TABLE marketplace_vendors ADD COLUMN IF NOT EXISTS travel_distance text NOT NULL DEFAULT 'Nigeria'`,
    sql`ALTER TABLE marketplace_vendors ADD COLUMN IF NOT EXISTS gallery jsonb NOT NULL DEFAULT '[]'::jsonb`,
    sql`ALTER TABLE marketplace_vendors ADD COLUMN IF NOT EXISTS highlights jsonb NOT NULL DEFAULT '[]'::jsonb`,
    sql`ALTER TABLE marketplace_vendors ADD COLUMN IF NOT EXISTS instagram text`,
    sql`ALTER TABLE marketplace_vendors ADD COLUMN IF NOT EXISTS response_time text NOT NULL DEFAULT 'Usually replies within 1 business day'`,
    sql`ALTER TABLE marketplace_vendors ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT 'Contact vendor to confirm availability'`,
    sql`
        CREATE TABLE IF NOT EXISTS vendor_packages (
          id text PRIMARY KEY,
          vendor_id text NOT NULL REFERENCES marketplace_vendors(id) ON DELETE CASCADE,
          title text NOT NULL,
          description text NOT NULL,
          price numeric(14, 2) NOT NULL,
          currency_code text NOT NULL DEFAULT 'NGN',
          featured boolean NOT NULL DEFAULT false,
          display_order integer NOT NULL DEFAULT 0,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE vendor_packages ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true`,
    sql`
        CREATE TABLE IF NOT EXISTS enquiries (
          id text PRIMARY KEY,
          customer_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
          vendor_id text NOT NULL REFERENCES marketplace_vendors(id) ON DELETE CASCADE,
          package_id text REFERENCES vendor_packages(id) ON DELETE SET NULL,
          requested_service text,
          wedding_date date,
          wedding_location text NOT NULL,
          guest_count text,
          budget_band text,
          contact_name text,
          contact_email text,
          message text NOT NULL,
          status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','active','closed')),
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS contact_name text`,
    sql`ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS contact_email text`,
    sql`
        CREATE TABLE IF NOT EXISTS conversations (
          id text PRIMARY KEY,
          enquiry_id text NOT NULL UNIQUE REFERENCES enquiries(id) ON DELETE CASCADE,
          customer_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
          vendor_id text NOT NULL REFERENCES marketplace_vendors(id) ON DELETE CASCADE,
          vendor_owner_clerk_user_id text REFERENCES smitten_users(clerk_user_id) ON DELETE SET NULL,
          last_message_at timestamptz NOT NULL DEFAULT now(),
          customer_last_read_at timestamptz,
          vendor_last_read_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`
        CREATE TABLE IF NOT EXISTS messages (
          id text PRIMARY KEY,
          conversation_id text NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
          sender_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
          body text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`
        CREATE TABLE IF NOT EXISTS quotes (
          id text PRIMARY KEY,
          conversation_id text NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
          enquiry_id text NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
          vendor_id text NOT NULL REFERENCES marketplace_vendors(id) ON DELETE CASCADE,
          vendor_owner_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
          customer_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
          title text NOT NULL,
          notes text,
          subtotal numeric(14,2) NOT NULL,
          discount_amount numeric(14,2) NOT NULL DEFAULT 0,
          additional_fees numeric(14,2) NOT NULL DEFAULT 0,
          total numeric(14,2) NOT NULL,
          currency_code text NOT NULL DEFAULT 'NGN',
          valid_until date,
          revision integer NOT NULL DEFAULT 1,
          status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','viewed','accepted','declined','expired')),
          sent_at timestamptz NOT NULL DEFAULT now(),
          viewed_at timestamptz,
          responded_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS payment_plan text NOT NULL DEFAULT 'full'`,
    sql`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS deposit_type text`,
    sql`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS deposit_value numeric(14,2) NOT NULL DEFAULT 0`,
    sql`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS deposit_amount numeric(14,2)`,
    sql`UPDATE quotes SET deposit_amount=total WHERE deposit_amount IS NULL`,
    sql`
        CREATE TABLE IF NOT EXISTS quote_items (
          id text PRIMARY KEY,
          quote_id text NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
          title text NOT NULL,
          description text,
          quantity integer NOT NULL DEFAULT 1,
          unit_price numeric(14,2) NOT NULL,
          line_total numeric(14,2) NOT NULL,
          display_order integer NOT NULL DEFAULT 0,
          created_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`
        CREATE TABLE IF NOT EXISTS bookings (
          id text PRIMARY KEY,
          quote_id text NOT NULL UNIQUE REFERENCES quotes(id) ON DELETE RESTRICT,
          conversation_id text NOT NULL UNIQUE REFERENCES conversations(id) ON DELETE RESTRICT,
          enquiry_id text NOT NULL REFERENCES enquiries(id) ON DELETE RESTRICT,
          vendor_id text NOT NULL REFERENCES marketplace_vendors(id) ON DELETE RESTRICT,
          vendor_owner_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE RESTRICT,
          customer_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE RESTRICT,
          wedding_date date,
          wedding_location text NOT NULL,
          service_summary text NOT NULL,
          total numeric(14,2) NOT NULL,
          currency_code text NOT NULL DEFAULT 'NGN',
          status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','completed','cancelled')),
          confirmed_at timestamptz NOT NULL DEFAULT now(),
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS completed_at timestamptz`,
    sql`ALTER TABLE marketplace_vendors ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'listed' CHECK (moderation_status IN ('listed','hidden'))`,
    sql`CREATE TABLE IF NOT EXISTS booking_reviews (
      id text PRIMARY KEY, booking_id text NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE RESTRICT,
      vendor_id text NOT NULL REFERENCES marketplace_vendors(id) ON DELETE RESTRICT,
      customer_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE RESTRICT,
      revision integer NOT NULL DEFAULT 1, rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5), title text NOT NULL, body text NOT NULL,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','hidden')),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    sql`CREATE INDEX IF NOT EXISTS booking_reviews_vendor_idx ON booking_reviews(vendor_id)`,
    // Serialize with review writes before recalculating existing catalogue scores.
    // The following statement gets a fresh READ COMMITTED snapshot after locks.
    sql`SELECT id FROM marketplace_vendors ORDER BY id FOR UPDATE`,
    sql`UPDATE marketplace_vendors v SET rating=COALESCE((SELECT round(avg(rating),2) FROM booking_reviews WHERE vendor_id=v.id AND status='published'),0),
      review_count=(SELECT count(*) FROM booking_reviews WHERE vendor_id=v.id AND status='published')`,
    sql`CREATE TABLE IF NOT EXISTS marketplace_admin_events (
      id text PRIMARY KEY, actor_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE RESTRICT,
      target_id text NOT NULL, action text NOT NULL, reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    )`,
    sql`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_plan text NOT NULL DEFAULT 'full'`,
    sql`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS deposit_amount numeric(14,2)`,
    sql`UPDATE bookings SET deposit_amount=total WHERE deposit_amount IS NULL`,
    // Preserve the terms of existing bookings; only new bookings use direct settlement.
    sql`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS settlement_mode text NOT NULL DEFAULT 'legacy_hold' CHECK (settlement_mode IN ('legacy_hold','direct'))`,
    sql`ALTER TABLE bookings ALTER COLUMN settlement_mode SET DEFAULT 'direct'`,
    sql`
        CREATE TABLE IF NOT EXISTS payment_orders (
          id text PRIMARY KEY,
          booking_id text NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
          customer_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE RESTRICT,
          vendor_owner_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE RESTRICT,
          provider text NOT NULL DEFAULT 'paystack',
          provider_reference text NOT NULL UNIQUE,
          provider_access_code text,
          authorization_url text,
          purpose text NOT NULL DEFAULT 'full' CHECK (purpose IN ('full','deposit','balance')),
          amount numeric(14,2) NOT NULL,
          currency_code text NOT NULL DEFAULT 'NGN',
          status text NOT NULL DEFAULT 'created' CHECK (status IN ('created','pending','paid','failed','cancelled','refunded')),
          funds_status text NOT NULL DEFAULT 'not_received' CHECK (funds_status IN ('not_received','held','releasable','released','refunded','disputed')),
          provider_paid_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS settlement_mode text NOT NULL DEFAULT 'legacy_hold' CHECK (settlement_mode IN ('legacy_hold','direct'))`,
    sql`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS vendor_subaccount_code text`,
    sql`ALTER TABLE payment_orders DROP CONSTRAINT IF EXISTS payment_orders_funds_status_check`,
    sql`ALTER TABLE payment_orders ADD CONSTRAINT payment_orders_funds_status_check CHECK (funds_status IN ('not_received','held','releasable','released','refunded','disputed','provider_managed'))`,
    sql`
        CREATE TABLE IF NOT EXISTS payment_events (
          id text PRIMARY KEY,
          payment_order_id text NOT NULL REFERENCES payment_orders(id) ON DELETE CASCADE,
          event_type text NOT NULL,
          payload jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE payment_events ADD COLUMN IF NOT EXISTS event_key text`,
    sql`
        CREATE TABLE IF NOT EXISTS provider_webhook_events (
          event_key text PRIMARY KEY,
          provider text NOT NULL DEFAULT 'paystack',
          event_type text NOT NULL,
          provider_reference text,
          payload jsonb NOT NULL DEFAULT '{}'::jsonb,
          status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','processed','failed')),
          error_message text,
          received_at timestamptz NOT NULL DEFAULT now(),
          processed_at timestamptz,
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`
        CREATE TABLE IF NOT EXISTS payment_reconciliations (
          id text PRIMARY KEY,
          payment_order_id text NOT NULL REFERENCES payment_orders(id) ON DELETE CASCADE,
          checked_by_clerk_user_id text REFERENCES smitten_users(clerk_user_id) ON DELETE SET NULL,
          result text NOT NULL CHECK (result IN ('matched','repaired','needs_attention')),
          local_status_before text NOT NULL,
          local_funds_status_before text NOT NULL,
          provider_status text NOT NULL,
          provider_amount numeric(14,2),
          provider_currency text,
          note text,
          provider_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`
        CREATE TABLE IF NOT EXISTS vendor_payout_profiles (
          vendor_owner_clerk_user_id text PRIMARY KEY REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
          provider text NOT NULL DEFAULT 'paystack',
          recipient_code text,
          account_name text,
          bank_name text,
          account_last4 text,
          status text NOT NULL DEFAULT 'unconfigured' CHECK (status IN ('unconfigured','pending','verified','disabled')),
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE vendor_payout_profiles ADD COLUMN IF NOT EXISTS subaccount_code text`,
    sql`ALTER TABLE vendor_payout_profiles ADD COLUMN IF NOT EXISTS provider_mode text CHECK (provider_mode IN ('test','live'))`,
    sql`
        CREATE TABLE IF NOT EXISTS payout_releases (
          id text PRIMARY KEY,
          payment_order_id text NOT NULL UNIQUE REFERENCES payment_orders(id) ON DELETE RESTRICT,
          vendor_owner_clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE RESTRICT,
          amount numeric(14,2) NOT NULL,
          currency_code text NOT NULL DEFAULT 'NGN',
          status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','paid','failed','cancelled')),
          provider_transfer_reference text,
          released_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`ALTER TABLE payout_releases ADD COLUMN IF NOT EXISTS provider_transfer_code text`,
    sql`
        CREATE TABLE IF NOT EXISTS payment_cases (
          id text PRIMARY KEY,
          payment_order_id text NOT NULL REFERENCES payment_orders(id) ON DELETE RESTRICT,
          booking_id text NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
          case_type text NOT NULL CHECK (case_type IN ('dispute','refund')),
          status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','processing','processed','failed','needs_attention')),
          opened_by_clerk_user_id text REFERENCES smitten_users(clerk_user_id) ON DELETE SET NULL,
          reason text,
          amount numeric(14,2),
          provider_reference text,
          resolved_by_clerk_user_id text REFERENCES smitten_users(clerk_user_id) ON DELETE SET NULL,
          resolved_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`
        CREATE TABLE IF NOT EXISTS notifications (
          id text PRIMARY KEY,
          clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
          type text NOT NULL,
          title text NOT NULL,
          body text NOT NULL,
          href text,
          unique_key text NOT NULL UNIQUE,
          read_at timestamptz,
          email_status text NOT NULL DEFAULT 'skipped' CHECK (email_status IN ('skipped','pending','sent','failed')),
          email_sent_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now()
        )
    `,
    sql`
        CREATE TABLE IF NOT EXISTS favourites (
          clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
          vendor_id text NOT NULL REFERENCES marketplace_vendors(id) ON DELETE CASCADE,
          created_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (clerk_user_id, vendor_id)
        )
    `,
    sql`CREATE INDEX IF NOT EXISTS smitten_users_role_idx ON smitten_users(role)`,
    sql`CREATE INDEX IF NOT EXISTS customer_profiles_location_idx ON customer_profiles(wedding_location)`,
    sql`CREATE INDEX IF NOT EXISTS customer_profiles_state_idx ON customer_profiles(wedding_state)`,
    sql`CREATE INDEX IF NOT EXISTS vendor_profiles_service_idx ON vendor_profiles(primary_service)`,
    sql`CREATE INDEX IF NOT EXISTS marketplace_vendors_category_idx ON marketplace_vendors(category)`,
    sql`CREATE INDEX IF NOT EXISTS marketplace_vendors_location_idx ON marketplace_vendors(location)`,
    sql`CREATE INDEX IF NOT EXISTS marketplace_vendors_state_idx ON marketplace_vendors(state)`,
    sql`CREATE INDEX IF NOT EXISTS vendor_packages_vendor_idx ON vendor_packages(vendor_id)`,
    sql`CREATE INDEX IF NOT EXISTS marketplace_vendors_owner_idx ON marketplace_vendors(owner_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS enquiries_customer_idx ON enquiries(customer_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS enquiries_vendor_idx ON enquiries(vendor_id)`,
    sql`CREATE INDEX IF NOT EXISTS enquiries_status_idx ON enquiries(status)`,
    sql`CREATE INDEX IF NOT EXISTS conversations_customer_idx ON conversations(customer_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS conversations_vendor_owner_idx ON conversations(vendor_owner_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS conversations_vendor_idx ON conversations(vendor_id)`,
    sql`CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages(conversation_id)`,
    sql`CREATE INDEX IF NOT EXISTS messages_sender_idx ON messages(sender_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS quotes_conversation_idx ON quotes(conversation_id)`,
    sql`CREATE INDEX IF NOT EXISTS quotes_vendor_owner_idx ON quotes(vendor_owner_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS quotes_customer_idx ON quotes(customer_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS quotes_status_idx ON quotes(status)`,
    sql`CREATE INDEX IF NOT EXISTS quote_items_quote_idx ON quote_items(quote_id)`,
    sql`CREATE UNIQUE INDEX IF NOT EXISTS bookings_conversation_unique ON bookings(conversation_id)`,
    sql`CREATE INDEX IF NOT EXISTS bookings_vendor_owner_idx ON bookings(vendor_owner_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS bookings_customer_idx ON bookings(customer_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings(status)`,
    sql`CREATE INDEX IF NOT EXISTS payment_orders_booking_idx ON payment_orders(booking_id)`,
    sql`CREATE INDEX IF NOT EXISTS payment_orders_customer_idx ON payment_orders(customer_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS payment_orders_vendor_idx ON payment_orders(vendor_owner_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS payment_orders_status_idx ON payment_orders(status)`,
    sql`CREATE INDEX IF NOT EXISTS payment_events_order_idx ON payment_events(payment_order_id)`,
    sql`CREATE UNIQUE INDEX IF NOT EXISTS payment_events_event_key_unique ON payment_events(event_key) WHERE event_key IS NOT NULL`,
    sql`CREATE UNIQUE INDEX IF NOT EXISTS payment_events_event_key_unique_full ON payment_events(event_key)`,
    sql`CREATE INDEX IF NOT EXISTS provider_webhook_events_reference_idx ON provider_webhook_events(provider_reference)`,
    sql`CREATE INDEX IF NOT EXISTS provider_webhook_events_status_idx ON provider_webhook_events(status)`,
    sql`CREATE INDEX IF NOT EXISTS payment_reconciliations_order_idx ON payment_reconciliations(payment_order_id,created_at DESC)`,
    sql`CREATE INDEX IF NOT EXISTS payout_releases_vendor_idx ON payout_releases(vendor_owner_clerk_user_id)`,
    sql`CREATE INDEX IF NOT EXISTS payout_releases_status_idx ON payout_releases(status)`,
    sql`CREATE TABLE IF NOT EXISTS workspace_activity_reads (
      clerk_user_id text NOT NULL REFERENCES smitten_users(clerk_user_id) ON DELETE CASCADE,
      section text NOT NULL CHECK (section IN ('quotes','bookings','payments')),
      entity_id text NOT NULL,
      seen_version_at timestamptz NOT NULL,
      PRIMARY KEY (clerk_user_id,section,entity_id)
    )`,
    sql`CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications(clerk_user_id,created_at DESC)`,
    sql`CREATE INDEX IF NOT EXISTS notifications_user_unread_idx ON notifications(clerk_user_id,read_at)`,
    sql`CREATE INDEX IF NOT EXISTS payment_cases_payment_idx ON payment_cases(payment_order_id)`,
    sql`CREATE INDEX IF NOT EXISTS payment_cases_booking_idx ON payment_cases(booking_id)`,
    sql`CREATE INDEX IF NOT EXISTS payment_cases_status_idx ON payment_cases(status)`,
    sql`CREATE INDEX IF NOT EXISTS favourites_user_idx ON favourites(clerk_user_id)`,
  ]);
}
