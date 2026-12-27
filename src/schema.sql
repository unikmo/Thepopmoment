CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY,
  order_ref TEXT NOT NULL UNIQUE,
  public_token TEXT NOT NULL UNIQUE,
  company TEXT NOT NULL,
  email TEXT NOT NULL,
  occasion TEXT NOT NULL,
  package TEXT NOT NULL CHECK (package IN ('spotlight', 'vip')),
  daypart TEXT NOT NULL CHECK (daypart IN ('daytime', 'nighttime', 'both')),
  rush BOOLEAN NOT NULL DEFAULT FALSE,
  creative_prep_count INTEGER NOT NULL DEFAULT 0 CHECK (creative_prep_count BETWEEN 0 AND 2),
  estimated_total_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'enquiry' CHECK (status IN (
    'enquiry', 'approved', 'paid', 'batched', 'scheduled', 'filmed', 'verified', 'delivered', 'cancelled'
  )),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'quote_sent', 'paid', 'waived')),
  payment_link TEXT,
  payment_reference TEXT,
  operator_notes TEXT,
  print_status TEXT NOT NULL DEFAULT 'not_applicable' CHECK (print_status IN (
    'not_applicable', 'pending', 'in_production', 'shipped', 'delivered'
  )),
  shipping_name TEXT,
  shipping_address TEXT,
  shipping_city TEXT,
  shipping_postal TEXT,
  shipping_country TEXT,
  tracking_number TEXT,
  clip_released BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS creatives (
  id UUID PRIMARY KEY,
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS batches (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  daypart TEXT NOT NULL CHECK (daypart IN ('daytime', 'nighttime')),
  shoot_date DATE NOT NULL,
  screen_name TEXT NOT NULL,
  screen_city TEXT,
  screen_location TEXT,
  vantage_point TEXT,
  blindspot_campaign_ref TEXT,
  proof_of_play_notes TEXT,
  freelancer_name TEXT,
  freelancer_email TEXT,
  freelancer_phone TEXT,
  shoot_window_start TIMESTAMPTZ,
  shoot_window_end TIMESTAMPTZ,
  vantage_instructions TEXT,
  freelancer_notes TEXT,
  freelancer_token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS batch_items (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  play_order INTEGER NOT NULL,
  scheduled_play_at TIMESTAMPTZ NOT NULL,
  proof_of_play_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (batch_id, booking_id),
  UNIQUE (batch_id, play_order)
);

CREATE TABLE IF NOT EXISTS footage (
  id UUID PRIMARY KEY,
  batch_id UUID REFERENCES batches(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('raw', 'clip')),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  clip_stored_name TEXT,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  released BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings (status);
CREATE INDEX IF NOT EXISTS bookings_package_idx ON bookings (package);
CREATE INDEX IF NOT EXISTS bookings_daypart_idx ON bookings (daypart);
CREATE INDEX IF NOT EXISTS bookings_payment_idx ON bookings (payment_status);
CREATE INDEX IF NOT EXISTS bookings_created_idx ON bookings (created_at DESC);
CREATE INDEX IF NOT EXISTS creatives_booking_idx ON creatives (booking_id);
CREATE INDEX IF NOT EXISTS batch_items_batch_idx ON batch_items (batch_id, play_order);
CREATE INDEX IF NOT EXISTS footage_batch_idx ON footage (batch_id);
CREATE INDEX IF NOT EXISTS footage_booking_idx ON footage (booking_id);
