import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

pg.types.setTypeParser(1082, value => value);
const cleanRow = row => Object.fromEntries(Object.entries(row).map(([key, value]) =>
  [key, value instanceof Date && /^\d{4}-\d{2}-\d{2}T00:00:00.000Z$/.test(value.toISOString())
    && ['arrival','departure','day','work_date','rate_date','review_date','starts_on','ends_on'].includes(key)
    ? value.toISOString().slice(0,10) : value]));

function wrap(client) {
  return {
    exec: sql => client.exec ? client.exec(sql) : client.query(sql),
    async all(sql, args = []) { return (await client.query(sql, args)).rows.map(cleanRow); },
    async one(sql, args = []) { return (await client.query(sql, args)).rows.map(cleanRow)[0] ?? null; }
  };
}

export async function openDatabase({ url, dir } = {}) {
  const embedded = url ? null : await PGlite.create(dir);
  const pool = url ? new pg.Pool({ connectionString: url }) : null;
  let tail = Promise.resolve();

  async function rawTransaction(fn) {
    if (embedded) return embedded.transaction(client => fn(wrap(client)));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(wrap(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  const db = Object.assign(wrap(embedded ?? pool), {
    async transaction(fn, { lock = true } = {}) {
      const run = () => rawTransaction(async tx => {
        if (lock) await tx.one('SELECT id FROM write_gate WHERE id=1 FOR UPDATE');
        tx.backupSource = async () => embedded?{file:await embedded.dumpDataDir('gzip')}:
          {url,snapshot:(await tx.one('SELECT pg_export_snapshot() AS id')).id};
        return fn(tx);
      });
      if (!embedded) return run();
      const work = tail.then(run);
      tail = work.catch(() => {});
      return work;
    },
    close: () => embedded ? embedded.close() : pool.end()
  });

  const folder = fileURLToPath(new URL('../migrations/', import.meta.url));
  const files = (await readdir(folder)).filter(file => file.endsWith('.sql')).sort();
  await db.transaction(async tx => {
    if (pool) await tx.one('SELECT pg_advisory_xact_lock(721055)');
    await tx.exec('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    for (const name of files) {
      if (await tx.one('SELECT name FROM migrations WHERE name=$1',[name])) continue;
      await tx.exec(await readFile(new URL('../migrations/'+name, import.meta.url), 'utf8'));
      await tx.one('INSERT INTO migrations(name) VALUES($1)',[name]);
    }
  }, { lock:false });
  return db;
}
