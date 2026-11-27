# Manual Bnovo import

Open **Director → Settings → Data Import** in the live instance. Select original Bnovo XLS, XLSX, CSV or ZIP exports and run **Import preview**. You can select up to eight files and 5,000 rows, with an 8 MB combined limit. File numbers in the report follow the upload order and the spreadsheet order within each ZIP.

Review the proposed operations and resolve unfamiliar room labels by selecting the physical room or individual bed. Refresh the preview after mapping. A mapping used by a successful import is saved for the next upload. Review the refreshed preview, check the confirmation box and apply. You can reopen recent reports or download JSON with row locations, outcomes and reasons. Reports omit guest names, contacts and booking identifiers.

## What the reports contain

Supported Bnovo workbooks can contain **Гости** and **Бронирования** tabs. Both tabs repeat the Bnovo **Код**. One identifies the lead guest, and the other supplies the booking row. Stay dates use day, month and year with local times. **Категория** and **Номер** locate the room or bed. **Взр./дети** gives occupancy, and **Источник** names the source channel. The importer preserves source dates, channel, room label, category, rate plan and reported financial amounts as evidence.

**Группа** is an optional display label. It does not identify individual reservations. **Телефон** and **Email** are optional contact fields. Private previews expire after 15 minutes, and file contents are processed in memory.

Bnovo room labels such as `Small-1`, `Yellow-5`, `Family`, `MIX-3`, `SIX-3` and `FEM-3` have predefined mappings to the physical inventory. Unknown labels need a director-selected room or bed. Missing or conflicting assignments, invalid occupancy and ambiguous records appear in the preview. A booking without an explicit status or cancellation date is provisionally marked **Pending**. Check-in and check-out times in the exports describe the scheduled stay. The importer only records an actual check-in or check-out status when the status is explicit.

When a report omits individual payments, currencies, or OTA booking identifiers, those values stay unverified. **Итого** and **Баланс** remain source evidence. The app displays charges and debt as unverified for these bookings and leaves the ledger and shifts untouched. When a future export has an explicit OTA identifier column, the importer preserves that identifier. Registration, tax assessments and other confirmations require separate evidence.

The import uses the Bnovo code to update existing imported reservations. It checks active dates, capacity, room and bed conflicts, and ownership of external identifiers again before applying. Repeated and previously applied older versions are skipped. Differing records for the same code in one upload require review. Local financial and operational changes are protected. A failed database write rolls back the entire set of proposed changes. The import reads files only and makes no request to Bnovo.

## Backup and restore

Before any reservation changes, TOPCHAN OS writes an authenticated, encrypted database backup to `data/live-import-backups` by default. A backup failure blocks the changes. For an external PostgreSQL server, install a compatible `pg_dump` on the application host, or set `TOPCHAN_PG_DUMP` to its path. The dump uses the database snapshot taken before the import.

The backup format uses AES-256-GCM. Set `TOPCHAN_IMPORT_BACKUP_KEY` to a 64-character hexadecimal key held in your secret manager. By default, the app generates a private `.topchan-bnovo-backup.key` in the backup directory's parent. Keep access to the data directory restricted to the application account and backup operators. Retain the key separately when copying backups off the machine.

To decrypt and validate a backup, run the following from the application directory. Choose a new destination file inside a private directory.

```sh
node --env-file-if-exists=.env server/restore-import-backup.mjs data/live-import-backups/BACKUP-ID.tcbackup private/restore-export
```

The command prints the backup format. For **pglite**, open the decrypted archive with `PGlite.create({ loadDataDir: new Blob([bytes]) })` using the application's pinned PGlite version. For **postgresql**, use `pg_restore` against a separate database. Verify the restored data before any production recovery. The command does not connect to or overwrite a database.

