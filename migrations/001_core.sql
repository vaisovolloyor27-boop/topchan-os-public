CREATE TABLE write_gate (id integer PRIMARY KEY);
INSERT INTO write_gate VALUES (1);
CREATE TABLE employees (
  id uuid PRIMARY KEY, username text UNIQUE NOT NULL, name text NOT NULL,
  role text NOT NULL CHECK(role IN ('director','admin','cook','housekeeping')),
  password_hash text NOT NULL, active boolean NOT NULL DEFAULT true,
  must_change boolean NOT NULL DEFAULT true, language text NOT NULL DEFAULT 'ru',
  phone text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (hash text PRIMARY KEY, employee_id uuid NOT NULL REFERENCES employees(id),
  expires_at timestamptz NOT NULL);
CREATE INDEX session_employee ON sessions(employee_id);
CREATE TABLE login_guards (key text PRIMARY KEY, attempts integer NOT NULL, reset_at timestamptz NOT NULL);
CREATE TABLE audit (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor uuid REFERENCES employees(id), action text NOT NULL, entity text NOT NULL,
  entity_id text, details jsonb NOT NULL DEFAULT '{}', at timestamptz NOT NULL DEFAULT now());
CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL);
INSERT INTO settings VALUES ('property','{"name":"Topchan Hostel","checkIn":"14:00","checkOut":"12:00"}'),
  ('discount','{"enabled":false}'), ('mode','"live"');
CREATE TABLE rooms (
  id uuid PRIMARY KEY, name text UNIQUE NOT NULL, category text NOT NULL,
  dorm boolean NOT NULL, capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 50),
  floor text, notes text, active boolean NOT NULL DEFAULT true,
  maintenance boolean NOT NULL DEFAULT false,
  cleaning text NOT NULL DEFAULT 'clean' CHECK(cleaning IN ('clean','dirty','cleaning','inspection'))
);
CREATE TABLE beds (id uuid PRIMARY KEY, room_id uuid NOT NULL REFERENCES rooms(id),
  label text NOT NULL, active boolean NOT NULL DEFAULT true, UNIQUE(room_id,label));
CREATE TABLE prices (room_id uuid NOT NULL REFERENCES rooms(id), occupancy integer NOT NULL CHECK(occupancy>0),
  usd_cents integer NOT NULL CHECK(usd_cents>=0), PRIMARY KEY(room_id,occupancy));
CREATE TABLE guests (id uuid PRIMARY KEY, name text NOT NULL, phone text, email text,
  notes text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE reservations (
  id uuid PRIMARY KEY, reference text UNIQUE NOT NULL,
  room_id uuid NOT NULL REFERENCES rooms(id), bed_id uuid REFERENCES beds(id),
  lead_guest_id uuid NOT NULL REFERENCES guests(id), arrival date NOT NULL, departure date NOT NULL,
  adults integer NOT NULL CHECK(adults>0), children integer NOT NULL CHECK(children>=0),
  source text NOT NULL, external_id text, status text NOT NULL CHECK(status IN
    ('pending','confirmed','checked_in','checked_out','cancelled','no_show')),
  base_uzs bigint NOT NULL CHECK(base_uzs>=0), discount_uzs bigint NOT NULL CHECK(discount_uzs BETWEEN 0 AND base_uzs),
  city_uzs bigint NOT NULL CHECK(city_uzs>=0), other_uzs bigint NOT NULL CHECK(other_uzs>=0),
  rate_uzs numeric(18,6) NOT NULL CHECK(rate_uzs>0),
  nightly_usd_cents integer NOT NULL CHECK(nightly_usd_cents>=0),
  special text, notes text, early boolean NOT NULL DEFAULT false,
  checked_in_at timestamptz, checked_out_at timestamptz, cancellation_reason text,
  created_by uuid NOT NULL REFERENCES employees(id), created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(departure>arrival)
);
CREATE UNIQUE INDEX reservation_external ON reservations(source,external_id) WHERE external_id IS NOT NULL;
CREATE INDEX reservation_availability ON reservations(room_id,bed_id,arrival,departure)
  WHERE status IN ('pending','confirmed','checked_in');
CREATE TABLE reservation_guests (
  id uuid PRIMARY KEY, reservation_id uuid NOT NULL REFERENCES reservations(id), position integer NOT NULL,
  guest_id uuid REFERENCES guests(id), child boolean NOT NULL, breakfast boolean NOT NULL, dietary text,
  UNIQUE(reservation_id,position)
);
CREATE TABLE registration (
  reservation_id uuid PRIMARY KEY REFERENCES reservations(id), state text NOT NULL,
  reference text, evidence text, updated_by uuid NOT NULL REFERENCES employees(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE shifts (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES employees(id),
  kind text NOT NULL CHECK(kind IN ('day','night')), start_at timestamptz NOT NULL DEFAULT now(),
  end_at timestamptz, opening bigint NOT NULL CHECK(opening>=0), opening_notes text, closing_notes text,
  counted bigint, expected bigint, discrepancy bigint, explanation text,
  reviewed_by uuid REFERENCES employees(id), reviewed_at timestamptz
);
CREATE UNIQUE INDEX only_one_open_shift_per_drawer ON shifts ((1)) WHERE end_at IS NULL;
CREATE TABLE ledger (
  id uuid PRIMARY KEY, shift_id uuid REFERENCES shifts(id), reservation_id uuid REFERENCES reservations(id),
  employee_id uuid NOT NULL REFERENCES employees(id), kind text NOT NULL CHECK(kind IN
    ('payment','refund','expense','cash_in','cash_out','partner','reversal')),
  channel text NOT NULL CHECK(channel IN ('cash','terminal','transfer','partner')),
  amount_uzs bigint NOT NULL CHECK(amount_uzs>0),
  original_minor bigint NOT NULL CHECK(original_minor>0), currency text NOT NULL CHECK(currency IN ('UZS','USD','EUR','RUB')),
  rate_uzs numeric(18,6) NOT NULL CHECK(rate_uzs>0), bucket text CHECK(bucket IN ('accommodation','city','other')),
  reference text, notes text, category text, reverses uuid UNIQUE REFERENCES ledger(id),
  idempotency_key uuid NOT NULL UNIQUE, request_hash text NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_reservation ON ledger(reservation_id);
CREATE INDEX ledger_shift ON ledger(shift_id);
CREATE TABLE cleaning_tasks (
  id uuid PRIMARY KEY, room_id uuid NOT NULL REFERENCES rooms(id), bed_id uuid REFERENCES beds(id),
  reservation_id uuid REFERENCES reservations(id), assignee uuid REFERENCES employees(id),
  state text NOT NULL CHECK(state IN ('dirty','cleaning','inspection','clean')),
  priority text NOT NULL CHECK(priority IN ('normal','high','urgent')), notes text,
  estimate integer NOT NULL DEFAULT 30 CHECK(estimate BETWEEN 1 AND 720),
  checklist jsonb NOT NULL DEFAULT '[]', problem text, photo bytea, photo_content_type text,
  created_by uuid NOT NULL REFERENCES employees(id), created_at timestamptz NOT NULL DEFAULT now(),
  started_by uuid REFERENCES employees(id), started_at timestamptz,
  finished_by uuid REFERENCES employees(id), finished_at timestamptz,
  inspected_by uuid REFERENCES employees(id), inspected_at timestamptz
);
CREATE UNIQUE INDEX cleaning_open_target ON cleaning_tasks(room_id,COALESCE(bed_id,'00000000-0000-0000-0000-000000000000'))
  WHERE state <> 'clean';
CREATE TABLE kitchen_service (day date PRIMARY KEY, state text NOT NULL CHECK(state IN ('planned','preparing','complete')),
  notes text, updated_by uuid REFERENCES employees(id), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE schedules (
  id uuid PRIMARY KEY, employee_id uuid NOT NULL REFERENCES employees(id), work_date date NOT NULL,
  start_time time NOT NULL, end_time time NOT NULL, kind text NOT NULL CHECK(kind IN ('day','night')),
  state text NOT NULL CHECK(state IN ('scheduled','absent','cancelled')), notes text,
  UNIQUE(employee_id,work_date,kind)
);
CREATE TABLE contacts (id uuid PRIMARY KEY, name text NOT NULL, position text, phone text NOT NULL,
  email text, category text NOT NULL, notes text, priority boolean NOT NULL DEFAULT false);
CREATE TABLE notification_reads (employee_id uuid NOT NULL REFERENCES employees(id), notification_key text NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(employee_id,notification_key));
CREATE TABLE debt_notes (id uuid PRIMARY KEY, reservation_id uuid NOT NULL REFERENCES reservations(id),
  actor uuid NOT NULL REFERENCES employees(id), state text NOT NULL, note text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION forbid_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Append-only history'; END; $$;
CREATE TRIGGER immutable_ledger BEFORE UPDATE OR DELETE ON ledger FOR EACH ROW EXECUTE FUNCTION forbid_history_mutation();
CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE ON audit FOR EACH ROW EXECUTE FUNCTION forbid_history_mutation();
