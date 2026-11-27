# TOPCHAN OS

TOPCHAN OS runs the front desk, kitchen, housekeeping, and director workspaces for Topchan Hostel, Tashkent. Each role uses the same PostgreSQL schema, and the server filters operations and data by employee permissions.

## Hosted demo

[Deploy the demo on Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2Fvaisovolloyor27-boop%2Ftopchan-os-public). The Blueprint launches a free web service and a private PostgreSQL database with fictional records. Choose a demo role on the HTTPS sign-in page. Demo changes persist while the [free database is active](https://render.com/docs/free#free-postgres), for 30 days after creation.

## Run locally

On Windows, after installing the dependencies once, double-click `Open-TOPCHAN-OS.cmd`. It opens TOPCHAN OS in your browser and starts the local demo server when needed, including after a computer restart.

Install Node.js 22 or later and pnpm. Run these commands from this directory.

```sh
pnpm install --frozen-lockfile
pnpm demo
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Choose a role on the sign-in page, then select **Sign in**. The demo uses the hostel’s property inventory and pricing, plus fictional operating records. Its PostgreSQL database persists in `data/demo` across restarts. Russian is the initial language. Use the header selector for English or Uzbek.

### Start an empty operating database

1. Copy `.env.example` to `.env`.
2. Set `TOPCHAN_DIRECTOR_NAME`, `TOPCHAN_DIRECTOR_USERNAME`, and a unique `TOPCHAN_DIRECTOR_PASSWORD` with at least 12 characters.
3. Stop the demo or set a different `PORT` for the live instance. Run `pnpm start`.
4. Sign in and change the temporary password. Remove the bootstrap password from `.env` after the first successful startup.

Live mode seeds the 17 physical private rooms, three dormitories, 20 individual dorm beds, and exact USD tariff tiers. It creates the bootstrap director and starts with no guest, booking, shift, or ledger records. Add staff and property contacts through the director workspace. With no database URL, PostgreSQL runs inside the Node process through PGlite and persists under `data/live`. Set `DATABASE_URL` when using a separate PostgreSQL server. Do not point demo and live processes to the same data directory.

## What works

| Area | Workflow |
| --- | --- |
| Identity | Individual employee accounts, scrypt password hashes, temporary-password change, reset and deactivation by the director, session revocation, per-administrator inspection permission and expense limits |
| Front desk | Guest records, reservation forms and calendars, date-range conflicts, one reservation per private room or dorm bed, check-in/out, outstanding balances, manual E-Mehmon evidence, messages and drafts |
| Housekeeping | Departure-generated cleaning tasks, task assignment and claiming, checklist, inspection or return, problem reporting and authorized photo retrieval |
| Kitchen | Checked-in guest counts, per-person breakfast entitlements, dietary notes, tomorrow’s forecast and a persistent service status |
| Finance and shifts | Separate cash, terminal, transfer and partner journals, integer UZS calculations, original currency and rate snapshots, partial payments, refunds, director reversals, opening cash and counted cash, discrepancy explanations and handover |
| Director | Staff and scheduling, inventory and price tiers, contacts, discount settings, evidence-backed statutory levy configuration, financial summaries, audit trail, reviews and reports |
| Connectors | CBU rate retrieval and cache, background synchronization jobs, Bnovo read-only staging and mapping, Yandex read-only ETG evidence lookup, manual partner verification, optional OpenAI review drafts |
| Reports | CSV ledger, debt and staff exports, date-range review reports, stored weekly snapshots, evidence-based theme counts and a permission-aware operations assistant |
| Manual data import | Director-only Bnovo file preview, room mapping, duplicate and conflict checks, encrypted backup and row-level reports |

### Verification

```sh
pnpm check
pnpm test
pnpm test:e2e
```

On Windows, Playwright uses installed Microsoft Edge. On other platforms, run `pnpm exec playwright install chromium` first. The test server uses an in-memory database and port 4191. Runtime data remains separate.

## Guides

- [Production setup, backups and security](docs/deployment.md)
- [Director and staff operations](docs/operations.md)
- [Manual Bnovo import and backup recovery](docs/bnovo-import.md)
- [ChatGPT Sites compatibility and hosting requirements](docs/sites-compatibility.md)
- [External integration status and limitations](docs/integrations.md)

## Project layout

- `migrations/` contains the ordered PostgreSQL schema and upgrade migrations.
- `server/` contains the HTTP router, identity and permissions, workflow services, database and provider adapters.
- `public/` contains the responsive PWA, Russian/English/Uzbek strings, and install icons.
- `test/` contains unit, database-backed HTTP, integration adapter and browser workflow tests.
