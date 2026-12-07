import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { withTransaction } from './connection.js';

export interface MigrationResult {
  applied: string[];
  totalApplied: number;
}

function getDefaultMigrationsDir(): string {
  // Works from both database/src (tsx/vitest) and database/dist (compiled JS)
  const fromParent = resolve(import.meta.dirname, '..', 'migrations');
  if (existsSync(fromParent)) {
    return fromParent;
  }
  return resolve(import.meta.dirname, '..', '..', 'migrations');
}

/**
 * Applies pending versioned .sql migrations in lexical order inside transactions.
 */
export function runMigrations(
  db: DatabaseSync,
  migrationsDir: string = getDefaultMigrationsDir(),
): MigrationResult {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const appliedRows = db
    .prepare('SELECT name FROM _migrations ORDER BY name ASC')
    .all() as Array<{ name: string }>;
  const appliedSet = new Set(appliedRows.map((row) => row.name));

  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const insertMigration = db.prepare('INSERT INTO _migrations (name) VALUES (?)');
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (appliedSet.has(file)) {
      continue;
    }

    const sql = readFileSync(join(migrationsDir, file), 'utf8');
    withTransaction(db, () => {
      db.exec(sql);
      insertMigration.run(file);
    });
    newlyApplied.push(file);
  }

  return {
    applied: newlyApplied,
    totalApplied: appliedSet.size + newlyApplied.length,
  };
}
