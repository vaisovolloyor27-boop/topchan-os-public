# Deployment and recovery

## Runtime

Use Node.js 22 or later with a maintained PostgreSQL server for a real deployment. Use separate database, app account, network and credentials from the demo. Retain one application instance initially. The background worker uses durable PostgreSQL jobs and a lease for claims. Every application write also acquires a short database lock to serialize checks across processes. The model favors reliability for one hostel and needs throughput testing before use at multiple properties.

1. Install dependencies with `pnpm install --frozen-lockfile`.
2. Provision an encrypted PostgreSQL volume and a property database. Use a TLS-validated database connection in `DATABASE_URL`.
3. Run the application with a dedicated service user and secrets supplied by the hosting environment.
4. Set `HOST=127.0.0.1`, `PORT=4173`, `PUBLIC_ORIGIN=https://your-hostname` and `TOPCHAN_SECURE_COOKIE=1`. Use a TLS-terminating reverse proxy and preserve the `Host` header.
5. On the first run, set a unique bootstrap director password and keep the value in the service secret store. Remove it once the director logs in and chooses a permanent password.
6. Use `pnpm start` as the service command. Give the process time to apply migrations before probing `/health`.
7. Verify the four staff roles, an expected and counted cash match, browser language persistence, mobile navigation, room labels and dates before switching real operations.

A Caddy reverse proxy on the same host can use this site definition.

```caddyfile
your-hostname {
  reverse_proxy 127.0.0.1:4173
}
```

The app serves a PWA manifest and a public offline page. The service worker caches public assets only. Operational data and requests go directly to the server, and an offline device cannot finalize a booking, payment or registration.

## Storage and backup

Schedule an encrypted daily database backup with retention appropriate to the property. PostgreSQL's custom archive format preserves the schema, sequences and data.

```sh
pg_dump --format=custom --file=topchan-backup.dump "$DATABASE_URL"
pg_restore --exit-on-error --no-owner --dbname="$TOPCHAN_RESTORE_DATABASE_URL" topchan-backup.dump
```

Restore to an empty, isolated PostgreSQL database, start the app against it, and verify room counts, overlapping booking rejection, sample ledger totals, and an archived shift. Keep an inventory of restore points and test it before use. For local PGlite, shut down the node process gracefully before copying the entire data directory. Validate backups with a separate process and data path. The database contains attached cleaning photos and must receive the same protection as other guest records.

## Operations and privacy

- Serve staff traffic through HTTPS. Limit network access to staff or an approved private network. Restrict database access to the application, backup identity and approved maintenance operators.
- Protect storage, backups and the database transport. Application-level field encryption for contact information and photos is a deployment hardening item. The system intentionally collects no passport scans or numbers.
- Define staff account review, data retention, disposal, device controls and incident procedures before handling guest data in a production environment.
- The audit and ledger reject updates and deletions at the database trigger level. Limit DB-owner privileges to approved maintenance operators. Application users make financial corrections through reversing entries.
- Monitor `/health`, JSON readiness and errors on stderr, PostgreSQL storage and backups, and the Integrations page. Route logs to the deployment's secured collection service.
- A separate PostgreSQL server, proxy, automatic backups and restoration remain tasks for the target deployment. The delivered local installation and automated browser tests use the embedded PostgreSQL engine. Run the smoke matrix against the target environment before using it for live data.
## Private access from a phone

The live Windows launcher can keep serving desktop users while Tailscale Serve provides a private HTTPS address for phones. The computer must stay powered on with TOPCHAN OS and Tailscale running.

Connect the computer and phone to the same authorized tailnet. Obtain this computer's full MagicDNS name, then place the exact HTTPS origin, for example `https://topchan.example.ts.net`, in `data/tailscale-origin.txt`. Restart the live launcher. TOPCHAN OS starts the HTTPS proxy's upstream listener on `127.0.0.1:4177` and applies secure session cookies and the configured origin to those requests. The same origin can be set through `TOPCHAN_TAILSCALE_ORIGIN` in an independently managed live process.

Configure Tailscale **Serve** on the computer to forward HTTPS to `http://127.0.0.1:4177`. Check that Serve reports access within the tailnet and verify the ordinary TOPCHAN OS login on the phone. The app's employee roles still apply. [Tailscale Serve documentation](https://tailscale.com/docs/features/tailscale-serve)
