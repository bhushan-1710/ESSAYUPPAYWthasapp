import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COST_TABLE,
  getEncryptedCredential,
  getSettings,
  hasEncryptedCredential,
  openDatabase,
  runMigrations,
  saveEncryptedCredential,
  updateSettings,
} from '../src/index.js';

describe('Settings & Secure Credentials Repository', () => {
  it('returns safe defaults and persists settings updates', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    try {
      const initial = getSettings(db);
      expect(initial).toEqual({
        defaultCountryCode: '+91',
        costTable: DEFAULT_COST_TABLE,
        backupFolder: './backups',
        selectedWabaId: null,
        selectedPhoneNumber: null,
        hasApiKey: false,
      });

      const updated = updateSettings(db, {
        defaultCountryCode: '+1',
        backupFolder: 'D:\\Backups\\Eassyupaay',
        selectedWabaId: 'waba_123',
        selectedPhoneNumber: '+919876543210',
        costTable: {
          marketing: 0.95,
          utility: 0.15,
          authentication: 0.15,
          currency: 'INR',
        },
      });

      expect(updated.defaultCountryCode).toBe('+1');
      expect(updated.selectedWabaId).toBe('waba_123');
      expect(updated.selectedPhoneNumber).toBe('+919876543210');
      expect(updated.costTable.marketing).toBe(0.95);
    } finally {
      db.close();
    }
  });

  it('stores and retrieves encrypted credential blobs without plaintext', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    try {
      expect(hasEncryptedCredential(db, 'ycloud_api_key')).toBe(false);
      saveEncryptedCredential(db, 'ycloud_api_key', 'AQAAANCMnd8BFdERjHoAwE/Cl+sBAAAA');
      expect(hasEncryptedCredential(db, 'ycloud_api_key')).toBe(true);
      expect(getEncryptedCredential(db, 'ycloud_api_key')).toBe('AQAAANCMnd8BFdERjHoAwE/Cl+sBAAAA');
      expect(getSettings(db).hasApiKey).toBe(true);
    } finally {
      db.close();
    }
  });
});
