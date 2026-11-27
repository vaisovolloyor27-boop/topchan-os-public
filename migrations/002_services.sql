CREATE TABLE exchange_rates (
  currency text NOT NULL, rate_date date NOT NULL, rate numeric(18,6) NOT NULL CHECK(rate>0),
  nominal integer NOT NULL CHECK(nominal>0), official_rate numeric(18,6) NOT NULL CHECK(official_rate>0),
  synced_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(currency,rate_date)
);
CREATE TABLE integration_jobs (
  id uuid PRIMARY KEY, provider text NOT NULL, slot text NOT NULL, state text NOT NULL
    CHECK(state IN ('queued','running','complete','failed')),
  payload jsonb NOT NULL DEFAULT '{}', attempts integer NOT NULL DEFAULT 0,
  requested_by uuid REFERENCES employees(id), due_at timestamptz NOT NULL DEFAULT now(),
  lease_id uuid, leased_until timestamptz, completed_at timestamptz, last_error text,
  records integer, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(provider,slot)
);
CREATE INDEX queue_due ON integration_jobs(state,due_at);
CREATE TABLE integration_events (
  provider text NOT NULL, external_id text NOT NULL, fingerprint text NOT NULL, summary jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(provider,external_id,fingerprint)
);
CREATE TABLE mail_evidence (
  id uuid PRIMARY KEY, reservation_id uuid NOT NULL REFERENCES reservations(id),
  message_id text NOT NULL, sender text NOT NULL, received_at timestamptz,
  state text NOT NULL DEFAULT 'candidate', trusted_sender boolean NOT NULL,
  at timestamptz NOT NULL DEFAULT now(), UNIQUE(reservation_id,message_id)
);
CREATE TABLE messages (
  id uuid PRIMARY KEY, reservation_id uuid NOT NULL REFERENCES reservations(id), category text NOT NULL,
  language text NOT NULL, state text NOT NULL CHECK(state IN ('draft','approved')), body text NOT NULL,
  updated_by uuid NOT NULL REFERENCES employees(id), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE reviews (
  id uuid PRIMARY KEY, source text NOT NULL, external_id text NOT NULL, display_name text,
  review_date date NOT NULL, rating numeric(4,1) NOT NULL CHECK(rating BETWEEN 0 AND 10), language text NOT NULL,
  body text, created_by uuid NOT NULL REFERENCES employees(id), created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(source,external_id)
);
CREATE INDEX reviews_range ON reviews(review_date);
CREATE TABLE review_replies (
  id uuid PRIMARY KEY, review_id uuid NOT NULL REFERENCES reviews(id), body text NOT NULL,
  state text NOT NULL CHECK(state IN ('draft','approved')), method text NOT NULL,
  author uuid NOT NULL REFERENCES employees(id), at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE weekly_reports (
  starts_on date PRIMARY KEY, ends_on date NOT NULL, report jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
