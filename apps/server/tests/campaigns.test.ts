import type { AddressInfo } from 'node:net';
import {
  createContact,
  deleteContact,
  listCampaignRecipients,
  openDatabase,
  runMigrations,
  updateContact,
  updateSettings,
  upsertTemplate,
} from '@eassyupaay/database';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { parseIstScheduleToUtc } from '../src/services/campaignsService.js';
import type { Logger } from '../src/utils/logger.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

const silentLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

function startCampaignsServer() {
  const db = openDatabase(':memory:');
  runMigrations(db);
  updateSettings(db, {
    selectedWabaId: 'waba_1',
    selectedPhoneNumber: '+919800000000',
    costTable: { marketing: 0.88, utility: 0.125, authentication: 0.125, currency: 'INR' },
  });

  upsertTemplate(db, {
    wabaId: 'waba_1',
    name: 'diwali_offer',
    language: 'hi',
    category: 'MARKETING',
    status: 'APPROVED',
    components: [
      {
        type: 'BODY',
        text: 'नमस्ते {{1}}, आपका कोड {{2}} है।',
        example: { body_text: [['राजेश', 'DIWALI20']] },
      },
    ],
  });

  upsertTemplate(db, {
    wabaId: 'waba_1',
    name: 'pending_tpl',
    language: 'en',
    category: 'UTILITY',
    status: 'PENDING',
    components: [{ type: 'BODY', text: 'Pending' }],
  });

  upsertTemplate(db, {
    wabaId: 'waba_other',
    name: 'other_waba_tpl',
    language: 'en',
    category: 'UTILITY',
    status: 'APPROVED',
    components: [{ type: 'BODY', text: 'Other WABA' }],
  });

  const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' });
  const app = createApp({ db, env, logger: silentLogger });

  return new Promise<{ baseUrl: string; db: typeof db }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      cleanups.push(
        () =>
          new Promise<void>((res, rej) => {
            server.close((err) => {
              db.close();
              if (err) rej(err);
              else res();
            });
          }),
      );
      resolve({ baseUrl: `http://127.0.0.1:${addr.port}`, db });
    });
  });
}

describe('Campaign Management & Preparation API', () => {
  it('enforces template approval, WABA match, and IST scheduling conversion', async () => {
    const { baseUrl } = await startCampaignsServer();

    const pendingRes = await fetch(`${baseUrl}/api/campaigns/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateWabaId: 'waba_1',
        templateName: 'pending_tpl',
        templateLanguage: 'en',
        audienceType: 'ALL',
      }),
    });
    expect(pendingRes.status).toBe(400);

    const wabaMismatch = await fetch(`${baseUrl}/api/campaigns/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateWabaId: 'waba_other',
        templateName: 'other_waba_tpl',
        templateLanguage: 'en',
        audienceType: 'ALL',
      }),
    });
    expect(wabaMismatch.status).toBe(400);

    // IST (+05:30) converts to UTC cleanly: 2030-01-15T10:30 IST === 2030-01-15T05:00:00.000Z
    expect(parseIstScheduleToUtc('2030-01-15T10:30', Date.parse('2026-01-01T00:00:00Z'))).toBe(
      '2030-01-15T05:00:00.000Z',
    );
    expect(() =>
      parseIstScheduleToUtc('2020-01-01T10:00', Date.parse('2026-01-01T00:00:00Z')),
    ).toThrow();
  });

  it('resolves ALL, TAGS, and PASTED audiences with independent suppression, variable rendering, cost, and frozen snapshots', async () => {
    const { baseUrl, db } = await startCampaignsServer();

    const c1 = createContact(db, { name: 'राजेश पाटील', phone: '+919876543210', tags: ['vip'] });
    createContact(db, { name: 'Anita', phone: '+919876543211', tags: ['vip2'] });
    createContact(db, { name: 'Opted Out', phone: '+919876543212', tags: ['vip'], optedOut: true });
    const supDel = createContact(db, {
      name: 'Suppressed Deleted',
      phone: '+919876543213',
      optedOut: true,
    });
    deleteContact(db, supDel.id);

    // TAGS exact match: 'vip' matches Rajesh (eligible) + Opted Out (excluded), NOT Anita ('vip2')
    const tagPreview = await fetch(`${baseUrl}/api/campaigns/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateWabaId: 'waba_1',
        templateName: 'diwali_offer',
        templateLanguage: 'hi',
        audienceType: 'TAGS',
        audienceFilter: { tags: ['vip'] },
        variableMapping: [
          { component: 'BODY', index: 1, sourceField: 'name', fallback: 'ग्राहक' },
          { component: 'BODY', index: 2, sourceField: 'static', fallback: 'FEST50' },
        ],
      }),
    });
    expect(tagPreview.status).toBe(200);
    const tagJson = (await tagPreview.json()) as {
      audienceSummary: { eligibleCount: number; excludedSuppressed: number };
      previews: Array<{ renderedBody: string }>;
      costEstimate: { available: boolean; totalCost: number; currency: string };
    };
    expect(tagJson.audienceSummary.eligibleCount).toBe(1);
    expect(tagJson.audienceSummary.excludedSuppressed).toBe(1);
    expect(tagJson.previews[0]!.renderedBody).toBe('नमस्ते राजेश पाटील, आपका कोड FEST50 है।');
    expect(tagJson.costEstimate).toMatchObject({
      available: true,
      totalCost: 0.88,
      currency: 'INR',
    });

    // PASTED: valid + duplicate + invalid + unknown + suppressed-deleted + opted-out
    const pastedPreview = await fetch(`${baseUrl}/api/campaigns/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateWabaId: 'waba_1',
        templateName: 'diwali_offer',
        templateLanguage: 'hi',
        audienceType: 'PASTED',
        audienceFilter: {
          pastedRaw: '9876543210\n+919876543210\n12345\n9899999999\n9876543213\n9876543212',
        },
        variableMapping: [
          { component: 'BODY', index: 1, sourceField: 'name', fallback: 'ग्राहक' },
          { component: 'BODY', index: 2, sourceField: 'static', fallback: 'FEST50' },
        ],
      }),
    });
    expect(pastedPreview.status).toBe(200);
    const pastedJson = (await pastedPreview.json()) as {
      audienceSummary: Record<string, number>;
    };
    expect(pastedJson.audienceSummary).toMatchObject({
      totalCandidates: 6,
      eligibleCount: 1,
      excludedDuplicate: 1,
      excludedInvalid: 1,
      excludedNotFound: 1,
      excludedSuppressed: 2,
    });

    // Missing variable mapping excludes recipient
    const missingMapPreview = await fetch(`${baseUrl}/api/campaigns/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateWabaId: 'waba_1',
        templateName: 'diwali_offer',
        templateLanguage: 'hi',
        audienceType: 'TAGS',
        audienceFilter: { tags: ['vip'] },
        variableMapping: [{ component: 'BODY', index: 1, sourceField: 'name', fallback: '' }],
      }),
    });
    const missingJson = (await missingMapPreview.json()) as {
      audienceSummary: { eligibleCount: number; excludedUnresolvedVariables: number };
    };
    expect(missingJson.audienceSummary.eligibleCount).toBe(0);
    expect(missingJson.audienceSummary.excludedUnresolvedVariables).toBe(1);

    // Create SCHEDULED campaign -> freezes snapshot
    const createRes = await fetch(`${baseUrl}/api/campaigns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Festival Broadcast',
        templateWabaId: 'waba_1',
        templateName: 'diwali_offer',
        templateLanguage: 'hi',
        audienceType: 'TAGS',
        audienceFilter: { tags: ['vip'] },
        variableMapping: [
          { component: 'BODY', index: 1, sourceField: 'name', fallback: 'ग्राहक' },
          { component: 'BODY', index: 2, sourceField: 'static', fallback: 'FEST50' },
        ],
        mode: 'SCHEDULED',
        scheduledAtIst: '2035-10-20T18:00',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      id: number;
      status: string;
      scheduledAt: string;
      estimatedRecipientCount: number;
    };
    expect(created.status).toBe('SCHEDULED');
    expect(created.scheduledAt).toBe('2035-10-20T12:30:00.000Z');
    expect(created.estimatedRecipientCount).toBe(1);

    // Mutate contact after preparation -> snapshot stays frozen
    updateContact(db, c1.id, { name: 'Edited Later', optedOut: true });
    const recipients = listCampaignRecipients(db, created.id);
    expect(recipients.items[0]!.recipientNameSnapshot).toBe('राजेश पाटील');
    expect(recipients.items[0]!.renderedMessageSnapshot).toContain('राजेश पाटील');

    // Unavailable cost rate (empty currency)
    updateSettings(db, {
      costTable: { marketing: 0.88, utility: 0.125, authentication: 0.125, currency: ' ' },
    });
    const noRateRes = await fetch(`${baseUrl}/api/campaigns/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateWabaId: 'waba_1',
        templateName: 'diwali_offer',
        templateLanguage: 'hi',
        audienceType: 'ALL',
        variableMapping: [
          { component: 'BODY', index: 1, sourceField: 'name', fallback: 'ग्राहक' },
          { component: 'BODY', index: 2, sourceField: 'static', fallback: 'FEST50' },
        ],
      }),
    });
    const noRateJson = (await noRateRes.json()) as { costEstimate: { available: boolean } };
    expect(noRateJson.costEstimate.available).toBe(false);
  });
});
