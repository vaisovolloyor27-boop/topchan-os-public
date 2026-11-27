CREATE TABLE reservation_external_links (
  provider text NOT NULL, external_id text NOT NULL, reservation_id uuid NOT NULL REFERENCES reservations(id),
  source_fingerprint text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(provider,external_id), UNIQUE(provider,reservation_id)
);
ALTER TABLE reservations ADD COLUMN rate_origin text NOT NULL DEFAULT 'manual'
  CHECK(rate_origin IN ('manual','cbu','demo'));
ALTER TABLE reservations ADD COLUMN rate_date date;
ALTER TABLE ledger ADD COLUMN rate_origin text NOT NULL DEFAULT 'manual'
  CHECK(rate_origin IN ('manual','cbu','identity','demo'));
ALTER TABLE ledger ADD COLUMN rate_date date;
ALTER TABLE shifts ADD COLUMN handover jsonb NOT NULL DEFAULT '{}';
ALTER TABLE employees ADD COLUMN can_inspect boolean NOT NULL DEFAULT true;
ALTER TABLE employees ADD COLUMN expense_limit_uzs bigint CHECK(expense_limit_uzs>=0);
CREATE TABLE statutory_levies (
  id uuid PRIMARY KEY, label text NOT NULL, starts_on date NOT NULL, ends_on date,
  per_person_night bigint NOT NULL CHECK(per_person_night>=0), authority_reference text NOT NULL,
  created_by uuid NOT NULL REFERENCES employees(id), created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(ends_on IS NULL OR ends_on>=starts_on)
);
CREATE TABLE levy_assessments (
  id uuid PRIMARY KEY, reservation_id uuid NOT NULL REFERENCES reservations(id), levy_id uuid REFERENCES statutory_levies(id),
  assessed bigint NOT NULL CHECK(assessed>=0), collected bigint NOT NULL CHECK(collected>=0),
  remitted bigint NOT NULL CHECK(remitted>=0), evidence text NOT NULL, actor uuid NOT NULL REFERENCES employees(id),
  assessment_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER immutable_levy_assessment BEFORE UPDATE OR DELETE ON levy_assessments FOR EACH ROW EXECUTE FUNCTION forbid_history_mutation();
