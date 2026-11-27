ALTER TABLE ledger DROP CONSTRAINT ledger_channel_check;
ALTER TABLE ledger ADD CONSTRAINT ledger_channel_check CHECK(channel IN ('cash','terminal','transfer','partner','other'));
