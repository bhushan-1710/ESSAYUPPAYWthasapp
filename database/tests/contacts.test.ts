import { describe, expect, it } from 'vitest';
import {
  bulkInsertContacts,
  createContact,
  deleteContact,
  DuplicatePhoneError,
  isPhoneSuppressed,
  listAllTags,
  listContacts,
  openDatabase,
  ResubscriptionRequiredError,
  resubscribeContact,
  runMigrations,
  updateContact,
  withTransaction,
} from '../src/index.js';

function createMigratedMemoryDb() {
  const db = openDatabase(':memory:');
  runMigrations(db);
  return db;
}

describe('Contacts Repository & Suppression Invariants', () => {
  it('supports create, edit, delete, exact tag filter, search, and pagination', () => {
    const db = createMigratedMemoryDb();
    try {
      const c1 = createContact(db, {
        name: 'राजेश पाटील',
        phone: '+919876543210',
        tags: ['vip', 'pune'],
      });
      const c2 = createContact(db, {
        name: 'अनीता शर्मा',
        phone: '+919876543211',
        tags: ['vip2'],
      });
      const c3 = createContact(db, {
        name: 'Vikram Joshi',
        phone: '+919876543212',
        tags: ['wholesale'],
        optedOut: true,
      });

      expect(c1.source).toBe('manual');
      expect(c3.optedOut).toBe(true);
      expect(c3.suppressed).toBe(true);
      expect(listAllTags(db)).toEqual(['pune', 'vip', 'vip2', 'wholesale']);

      // Exact tag matching: 'vip' must NOT match 'vip2'
      const vipOnly = listContacts(db, { tag: 'vip' });
      expect(vipOnly.total).toBe(1);
      expect(vipOnly.items[0]!.id).toBe(c1.id);

      // Search by Devanagari name or phone
      expect(listContacts(db, { search: 'पाटील' }).total).toBe(1);
      expect(listContacts(db, { search: '3211' }).items[0]!.id).toBe(c2.id);

      // Opt-out filter
      expect(listContacts(db, { optedOut: true }).total).toBe(1);
      expect(listContacts(db, { optedOut: false }).total).toBe(2);

      // Pagination
      const page1 = listContacts(db, { page: 1, pageSize: 2 });
      const page2 = listContacts(db, { page: 2, pageSize: 2 });
      expect(page1.items).toHaveLength(2);
      expect(page2.items).toHaveLength(1);
      expect(page1.total).toBe(3);

      // Edit name and tags
      const updated = updateContact(db, c2.id, { name: 'Anita Sharma', tags: ['retail'] });
      expect(updated.name).toBe('Anita Sharma');
      expect(updated.tags).toEqual(['retail']);

      // Duplicate phone rejected
      expect(() =>
        createContact(db, { name: 'Dup', phone: '+919876543210' }),
      ).toThrow(DuplicatePhoneError);

      // Delete active contact
      expect(deleteContact(db, c2.id)).toBe(true);
      expect(deleteContact(db, c2.id)).toBe(false);
    } finally {
      db.close();
    }
  });

  it('preserves suppression across deletion and re-import, and requires explicit resubscription', () => {
    const db = createMigratedMemoryDb();
    try {
      const contact = createContact(db, {
        name: 'Suresh',
        phone: '+919811112222',
        optedOut: true,
      });
      expect(isPhoneSuppressed(db, '+919811112222')).toBe(true);

      // Normal edit cannot silently resubscribe
      expect(() => updateContact(db, contact.id, { optedOut: false })).toThrow(
        ResubscriptionRequiredError,
      );

      // Deletion must NOT remove suppression
      expect(deleteContact(db, contact.id)).toBe(true);
      expect(isPhoneSuppressed(db, '+919811112222')).toBe(true);

      // Re-importing must keep optedOut = true
      const bulkRes = bulkInsertContacts(
        db,
        [{ name: 'Suresh Reimported', phone: '+919811112222', tags: ['reimport'] }],
        'csv_import',
      );
      expect(bulkRes).toEqual({ inserted: 1, insertedSuppressed: 1, skippedExisting: 0 });

      const reimported = listContacts(db, { search: '9811112222' }).items[0]!;
      expect(reimported.optedOut).toBe(true);
      expect(reimported.suppressed).toBe(true);

      // Explicit resubscription removes suppression and writes audit row
      const resubscribed = resubscribeContact(db, reimported.id, 'Verified WhatsApp opt-in');
      expect(resubscribed.optedOut).toBe(false);
      expect(resubscribed.suppressed).toBe(false);
      expect(isPhoneSuppressed(db, '+919811112222')).toBe(false);

      const auditRows = db
        .prepare('SELECT phone, reason FROM resubscription_audit WHERE phone = ?')
        .all('+919811112222') as Array<{ phone: string; reason: string }>;
      expect(auditRows).toEqual([
        { phone: '+919811112222', reason: 'Verified WhatsApp opt-in' },
      ]);

      // Deleting and re-importing after valid resubscription preserves eligibility & audit history
      expect(deleteContact(db, reimported.id)).toBe(true);
      const reimportAfterResub = bulkInsertContacts(
        db,
        [{ name: 'Suresh Eligible', phone: '+919811112222', tags: ['eligible'] }],
        'csv_import',
      );
      expect(reimportAfterResub).toEqual({
        inserted: 1,
        insertedSuppressed: 0,
        skippedExisting: 0,
      });

      const eligibleContact = listContacts(db, { search: '9811112222' }).items[0]!;
      expect(eligibleContact.optedOut).toBe(false);
      expect(eligibleContact.suppressed).toBe(false);

      const preservedAudit = db
        .prepare('SELECT COUNT(*) AS c FROM resubscription_audit WHERE phone = ?')
        .get('+919811112222') as { c: number };
      expect(preservedAudit.c).toBe(1);
    } finally {
      db.close();
    }
  });

  it('rolls back entire transaction on failure', () => {
    const db = createMigratedMemoryDb();
    try {
      expect(() =>
        withTransaction(db, () => {
          db.prepare('INSERT INTO contacts (name, phone) VALUES (?, ?)').run(
            'First',
            '+919800000001',
          );
          // Duplicate phone triggers UNIQUE constraint failure
          db.prepare('INSERT INTO contacts (name, phone) VALUES (?, ?)').run(
            'Second',
            '+919800000001',
          );
        }),
      ).toThrow();

      expect(listContacts(db).total).toBe(0);
    } finally {
      db.close();
    }
  });
});
