import { describe, expect, it } from 'vitest';
import {
  CampaignNotEditableError,
  createCampaignWithRecipients,
  createContact,
  deleteCampaign,
  deleteContact,
  getCampaignById,
  listCampaignRecipients,
  listCampaigns,
  openDatabase,
  runMigrations,
  updateCampaignWithRecipients,
  updateContact,
} from '../src/index.js';

describe('Campaigns Repository & Snapshot Integrity', () => {
  it('creates, filters, updates, and deletes campaigns while preserving frozen snapshots', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    try {
      const c1 = createContact(db, { name: 'राजेश पाटील', phone: '+919876543210', tags: ['vip'] });

      const campaign = createCampaignWithRecipients(
        db,
        {
          name: 'Diwali Offer',
          templateId: null,
          templateName: 'diwali_offer',
          templateLanguage: 'hi',
          templateCategory: 'MARKETING',
          wabaId: 'waba_1',
          senderPhoneNumber: '+919800000000',
          audienceType: 'ALL',
          audienceFilter: {},
          variableMapping: [{ component: 'BODY', index: 1, sourceField: 'name', fallback: 'Customer' }],
          status: 'READY',
          scheduledAt: null,
          estimatedRecipientCount: 1,
          estimatedCost: 0.88,
          currency: 'INR',
          costRatePerMessage: 0.88,
        },
        [
          {
            contactId: c1.id,
            recipientNameSnapshot: c1.name,
            recipientPhoneSnapshot: c1.phone,
            renderedVariables: { header: [], body: ['राजेश पाटील'], buttonUrls: [] },
            renderedMessageSnapshot: 'नमस्ते राजेश पाटील',
          },
        ],
      );

      expect(campaign.status).toBe('READY');
      expect(listCampaigns(db, { status: 'READY', search: 'Diwali' }).total).toBe(1);

      // Editing or deleting the contact later must NEVER modify frozen snapshots
      updateContact(db, c1.id, { name: 'Changed Name', phone: '+919876549999' });
      let recipients = listCampaignRecipients(db, campaign.id);
      expect(recipients.items[0]!.recipientNameSnapshot).toBe('राजेश पाटील');
      expect(recipients.items[0]!.recipientPhoneSnapshot).toBe('+919876543210');

      deleteContact(db, c1.id);
      recipients = listCampaignRecipients(db, campaign.id);
      expect(recipients.total).toBe(1);
      expect(recipients.items[0]!.contactId).toBeNull();
      expect(recipients.items[0]!.recipientNameSnapshot).toBe('राजेश पाटील');

      // Update campaign to DRAFT
      const updated = updateCampaignWithRecipients(
        db,
        campaign.id,
        {
          ...campaign,
          name: 'Diwali Draft',
          status: 'DRAFT',
        },
        [],
      );
      expect(updated.name).toBe('Diwali Draft');
      expect(listCampaignRecipients(db, campaign.id).total).toBe(0);

      // Non-mutable status (RUNNING) blocks update and delete
      db.prepare("UPDATE campaigns SET status = 'RUNNING' WHERE id = ?").run(campaign.id);
      expect(() =>
        updateCampaignWithRecipients(db, campaign.id, { ...updated, status: 'DRAFT' }, []),
      ).toThrow(CampaignNotEditableError);
      expect(() => deleteCampaign(db, campaign.id)).toThrow(CampaignNotEditableError);

      db.prepare("UPDATE campaigns SET status = 'DRAFT' WHERE id = ?").run(campaign.id);
      expect(deleteCampaign(db, campaign.id)).toBe(true);
      expect(getCampaignById(db, campaign.id)).toBeNull();
    } finally {
      db.close();
    }
  });

  it('rolls back entire transaction when duplicate recipients exist in the same campaign', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    try {
      expect(() =>
        createCampaignWithRecipients(
          db,
          {
            name: 'Dup Test',
            templateId: null,
            templateName: 't1',
            templateLanguage: 'en',
            templateCategory: 'UTILITY',
            wabaId: 'w1',
            senderPhoneNumber: '+919800000000',
            audienceType: 'ALL',
            audienceFilter: {},
            variableMapping: [],
            status: 'READY',
            scheduledAt: null,
            estimatedRecipientCount: 2,
            estimatedCost: 0.25,
            currency: 'INR',
            costRatePerMessage: 0.125,
          },
          [
            {
              contactId: null,
              recipientNameSnapshot: 'A',
              recipientPhoneSnapshot: '+919876543210',
              renderedVariables: { header: [], body: [], buttonUrls: [] },
              renderedMessageSnapshot: 'Hi',
            },
            {
              contactId: null,
              recipientNameSnapshot: 'B',
              recipientPhoneSnapshot: '+919876543210',
              renderedVariables: { header: [], body: [], buttonUrls: [] },
              renderedMessageSnapshot: 'Hi',
            },
          ],
        ),
      ).toThrow();

      expect(listCampaigns(db).total).toBe(0);
    } finally {
      db.close();
    }
  });
});
