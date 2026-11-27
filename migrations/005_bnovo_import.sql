ALTER TABLE reservations ALTER COLUMN base_uzs DROP NOT NULL;
ALTER TABLE reservations ALTER COLUMN rate_uzs DROP NOT NULL;
ALTER TABLE reservations ALTER COLUMN nightly_usd_cents DROP NOT NULL;

CREATE TABLE bnovo_import_runs (
  id uuid PRIMARY KEY,
  actor uuid NOT NULL REFERENCES employees(id),
  outcome text NOT NULL CHECK(outcome IN ('applied','failed')),
  backup_id uuid,
  report jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bnovo_import_runs_recent ON bnovo_import_runs(created_at DESC);

CREATE TABLE bnovo_import_units (
  label_key text PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES rooms(id),
  bed_id uuid REFERENCES beds(id)
);

CREATE TABLE bnovo_import_links (
  reservation_id uuid PRIMARY KEY REFERENCES reservations(id),
  bnovo_code text NOT NULL,
  fingerprint text NOT NULL,
  applied_state jsonb NOT NULL
);
CREATE UNIQUE INDEX bnovo_import_code ON bnovo_import_links(upper(bnovo_code));

CREATE TABLE bnovo_import_versions (
  reservation_id uuid NOT NULL REFERENCES bnovo_import_links(reservation_id),
  fingerprint text NOT NULL,
  run_id uuid NOT NULL REFERENCES bnovo_import_runs(id),
  evidence jsonb NOT NULL,
  PRIMARY KEY(reservation_id,fingerprint)
);

-- The master price list includes four-person occupancy for this room.
UPDATE rooms SET capacity=4 WHERE name='Blue Family' AND category='Blue Family' AND NOT dorm AND capacity=3;
INSERT INTO prices(room_id,occupancy,usd_cents)
  SELECT id,4,5100 FROM rooms WHERE name='Blue Family' AND category='Blue Family' AND NOT dorm AND capacity>=4
  ON CONFLICT DO NOTHING;
