import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url));
export const defaultDbPath = fileURLToPath(new URL('../../../data/fulfillops.sqlite', import.meta.url));
export interface Database {
  raw: DatabaseSync;
  run(sql: string, ...args: any[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  one<T = any>(sql: string, ...args: any[]): T | undefined;
  all<T = any>(sql: string, ...args: any[]): T[];
  transaction<T>(fn: () => T): T;
  close(): void;
}
export function openDatabase(path = process.env.FULFILLOPS_DB || defaultDbPath): Database {
  const filename = path === ':memory:' ? path : resolve(path);
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const raw = new DatabaseSync(filename);
  raw.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
  const db: Database = {
    raw,
    run: (sql, ...args) => raw.prepare(sql).run(...args),
    one: (sql, ...args) => { const row = raw.prepare(sql).get(...args); return row ? {...row} as any : undefined; },
    all: (sql, ...args) => raw.prepare(sql).all(...args).map(row => ({...row})) as any,
    transaction(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        raw.exec('COMMIT');
        return result;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => raw.close()
  };
  db.transaction(() => {
    raw.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
    for (const name of readdirSync(migrationsDir).filter(x => x.endsWith('.sql')).sort()) {
      if (db.one('SELECT name FROM schema_migrations WHERE name = ?', name)) continue;
      raw.exec(readFileSync(join(migrationsDir,name),'utf8'));
      db.run('INSERT INTO schema_migrations VALUES (?,?)',name,new Date().toISOString());
    }
  });
  return db;
}
