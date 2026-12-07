import { DatabaseSync } from 'node:sqlite';

export interface DatabaseHealth {
  connected: boolean;
  appliedMigrations: number;
}

/**
 * Checks database connectivity and counts applied migrations using prepared statements.
 */
export function getDatabaseHealth(db: DatabaseSync): DatabaseHealth {
  db.prepare('SELECT 1 AS ok').get();

  const tableExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_migrations'")
    .get() as { name: string } | undefined;

  if (!tableExists) {
    return { connected: true, appliedMigrations: 0 };
  }

  const row = db.prepare('SELECT COUNT(*) AS count FROM _migrations').get() as { count: number };
  return {
    connected: true,
    appliedMigrations: Number(row.count),
  };
}
