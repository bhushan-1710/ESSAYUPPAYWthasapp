import { DatabaseSync } from 'node:sqlite';
import type { AppSettings, CostTable, UpdateSettingsDto } from '@eassyupaay/shared';
import { withTransaction } from './connection.js';

export const DEFAULT_COST_TABLE: CostTable = {
  marketing: 0.88,
  utility: 0.125,
  authentication: 0.125,
  currency: 'INR',
};

export const DEFAULT_SETTINGS: Omit<AppSettings, 'hasApiKey'> = {
  defaultCountryCode: '+91',
  costTable: DEFAULT_COST_TABLE,
  backupFolder: './backups',
  selectedWabaId: null,
  selectedPhoneNumber: null,
};

function readSettingRaw(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

function writeSettingRaw(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
  ).run(key, value);
}

export function hasEncryptedCredential(db: DatabaseSync, key: string): boolean {
  const row = db.prepare('SELECT 1 AS found FROM secure_credentials WHERE key = ?').get(key) as
    | { found: number }
    | undefined;
  return Boolean(row);
}

export function getEncryptedCredential(db: DatabaseSync, key: string): string | null {
  const row = db
    .prepare('SELECT encrypted_blob FROM secure_credentials WHERE key = ?')
    .get(key) as { encrypted_blob: string } | undefined;
  return row ? row.encrypted_blob : null;
}

export function saveEncryptedCredential(
  db: DatabaseSync,
  key: string,
  encryptedBlob: string,
): void {
  db.prepare(
    `INSERT INTO secure_credentials (key, encrypted_blob, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET encrypted_blob = excluded.encrypted_blob, updated_at = datetime('now')`,
  ).run(key, encryptedBlob);
}

export function getSettings(db: DatabaseSync): AppSettings {
  const defaultCountryCode = readSettingRaw(db, 'defaultCountryCode') ?? DEFAULT_SETTINGS.defaultCountryCode;
  const backupFolder = readSettingRaw(db, 'backupFolder') ?? DEFAULT_SETTINGS.backupFolder;
  const selectedWabaId = readSettingRaw(db, 'selectedWabaId');
  const selectedPhoneNumber = readSettingRaw(db, 'selectedPhoneNumber');

  let costTable = DEFAULT_COST_TABLE;
  const costRaw = readSettingRaw(db, 'costTable');
  if (costRaw) {
    try {
      costTable = JSON.parse(costRaw) as CostTable;
    } catch {
      costTable = DEFAULT_COST_TABLE;
    }
  }

  return {
    defaultCountryCode,
    costTable,
    backupFolder,
    selectedWabaId: selectedWabaId || null,
    selectedPhoneNumber: selectedPhoneNumber || null,
    hasApiKey: hasEncryptedCredential(db, 'ycloud_api_key'),
  };
}

export function updateSettings(db: DatabaseSync, patch: UpdateSettingsDto): AppSettings {
  return withTransaction(db, () => {
    if (patch.defaultCountryCode !== undefined) {
      writeSettingRaw(db, 'defaultCountryCode', patch.defaultCountryCode);
    }
    if (patch.costTable !== undefined) {
      writeSettingRaw(db, 'costTable', JSON.stringify(patch.costTable));
    }
    if (patch.backupFolder !== undefined) {
      writeSettingRaw(db, 'backupFolder', patch.backupFolder);
    }
    if (patch.selectedWabaId !== undefined) {
      if (patch.selectedWabaId === null) {
        db.prepare('DELETE FROM settings WHERE key = ?').run('selectedWabaId');
      } else {
        writeSettingRaw(db, 'selectedWabaId', patch.selectedWabaId);
      }
    }
    if (patch.selectedPhoneNumber !== undefined) {
      if (patch.selectedPhoneNumber === null) {
        db.prepare('DELETE FROM settings WHERE key = ?').run('selectedPhoneNumber');
      } else {
        writeSettingRaw(db, 'selectedPhoneNumber', patch.selectedPhoneNumber);
      }
    }

    return getSettings(db);
  });
}
