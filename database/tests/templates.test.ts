import { describe, expect, it } from 'vitest';
import {
  getLastTemplateSyncTime,
  getTemplate,
  listTemplates,
  markTemplateDeleted,
  openDatabase,
  runMigrations,
  syncTemplatesForWaba,
  upsertTemplate,
} from '../src/index.js';

describe('Templates Repository', () => {
  it('persists, upserts on unique (wabaId, name, language), filters, and syncs templates', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    try {
      const t1 = upsertTemplate(
        db,
        {
          officialTemplateId: 'meta_1',
          wabaId: 'waba_1',
          name: 'diwali_offer',
          language: 'en_US',
          category: 'MARKETING',
          components: [{ type: 'BODY', text: 'Hi {{1}}', example: { body_text: [['Asha']] } }],
          status: 'PENDING',
          qualityRating: 'UNKNOWN',
        },
        '2026-12-08T00:00:00.000Z',
      );
      expect(t1.status).toBe('PENDING');

      // Upsert updates status & rejection reason
      const updated = upsertTemplate(
        db,
        {
          officialTemplateId: 'meta_1',
          wabaId: 'waba_1',
          name: 'diwali_offer',
          language: 'en_US',
          category: 'MARKETING',
          components: [{ type: 'BODY', text: 'Hi {{1}}', example: { body_text: [['Asha']] } }],
          status: 'REJECTED',
          qualityRating: 'RED',
          rejectionReason: 'Promotional link broken',
        },
        '2026-12-08T00:05:00.000Z',
      );
      expect(updated.status).toBe('REJECTED');
      expect(updated.rejectionReason).toBe('Promotional link broken');
      expect(listTemplates(db, { wabaId: 'waba_1' })).toHaveLength(1);

      // Sync with one approved + one paused; diwali_offer omitted -> marked DELETED
      const syncRes = syncTemplatesForWaba(
        db,
        'waba_1',
        [
          {
            wabaId: 'waba_1',
            name: 'order_ready',
            language: 'hi',
            category: 'UTILITY',
            components: [{ type: 'BODY', text: 'ऑर्डर तैयार है' }],
            status: 'APPROVED',
            qualityRating: 'GREEN',
          },
          {
            wabaId: 'waba_1',
            name: 'paused_tpl',
            language: 'en',
            category: 'MARKETING',
            components: [{ type: 'BODY', text: 'Paused' }],
            status: 'PAUSED',
            qualityRating: 'YELLOW',
          },
        ],
        '2026-12-08T00:10:00.000Z',
      );
      expect(syncRes).toEqual({ synced: 2, markedDeleted: 1 });
      expect(getTemplate(db, 'waba_1', 'diwali_offer', 'en_US')?.status).toBe('DELETED');
      expect(getLastTemplateSyncTime(db, 'waba_1')).toBe('2026-12-08T00:10:00.000Z');

      // Filtering
      expect(listTemplates(db, { eligibleOnly: true })).toHaveLength(1);
      expect(listTemplates(db, { eligibleOnly: true })[0]!.name).toBe('order_ready');
      expect(listTemplates(db, { category: 'UTILITY', language: 'hi' })).toHaveLength(1);
      expect(listTemplates(db, { status: 'PAUSED' })).toHaveLength(1);

      expect(markTemplateDeleted(db, 'waba_1', 'order_ready', 'hi')).toBe(true);
      expect(listTemplates(db, { eligibleOnly: true })).toHaveLength(0);
    } finally {
      db.close();
    }
  });
});
