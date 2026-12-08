import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getDatabaseHealth, openDatabase, runMigrations } from '../src/index.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Database & Migrations', () => {
  it('initializes an in-memory database and runs migrations idempotently', () => {
    const db = openDatabase(':memory:');
    try {
      const firstRun = runMigrations(db);
      expect(firstRun.applied).toEqual([
        '001_initial_schema.sql',
        '002_contacts_and_suppression.sql',
        '003_settings_and_credentials.sql',
        '004_templates.sql',
        '005_campaigns.sql',
      ]);
      expect(firstRun.totalApplied).toBe(5);

      const secondRun = runMigrations(db);
      expect(secondRun.applied).toEqual([]);
      expect(secondRun.totalApplied).toBe(5);

      const health = getDatabaseHealth(db);
      expect(health).toEqual({ connected: true, appliedMigrations: 5 });
    } finally {
      db.close();
    }
  });

  it('rolls back failed migrations without recording them', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eassyupaay-mig-'));
    tempDirs.push(dir);

    writeFileSync(join(dir, '001_ok.sql'), 'CREATE TABLE test_ok (id INTEGER PRIMARY KEY);');
    writeFileSync(join(dir, '002_bad.sql'), 'THIS IS NOT VALID SQL;');

    const db = openDatabase(':memory:');
    try {
      expect(() => runMigrations(db, dir)).toThrow();
      const health = getDatabaseHealth(db);
      expect(health.appliedMigrations).toBe(1);
    } finally {
      db.close();
    }
  });
});
