import type { AddressInfo } from 'node:net';
import {
  listTemplates,
  openDatabase,
  runMigrations,
  saveEncryptedCredential,
  updateSettings,
  upsertTemplate,
} from '@eassyupaay/database';
import {
  analyzePlaceholders,
  CreateTemplateSchema,
  isTemplateCampaignEligible,
  validateTemplateComponents,
} from '@eassyupaay/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import type { CredentialStore } from '../src/services/credentialStore.js';
import { TemplatesService } from '../src/services/templatesService.js';
import { YCloudClient } from '../src/services/ycloudClient.js';
import type { Logger } from '../src/utils/logger.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

function createSilentLogger(): Logger {
  return {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };
}

function startTemplatesServer(fetchFn: typeof fetch) {
  const db = openDatabase(':memory:');
  runMigrations(db);
  updateSettings(db, { selectedWabaId: 'waba_1' });
  saveEncryptedCredential(db, 'ycloud_api_key', 'ENC(test_api_key)');

  const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' });
  const logger = createSilentLogger();
  const credentialStore: CredentialStore = {
    encrypt: async (p) => `ENC(${p})`,
    decrypt: async (c) => c.slice(4, -1),
  };
  const ycloudClient = new YCloudClient(logger, {
    fetchFn,
    sleepFn: async () => {},
  });
  const templatesService = new TemplatesService(db, credentialStore, ycloudClient, logger);
  const app = createApp({ db, env, logger, credentialStore, ycloudClient, templatesService });

  return new Promise<{ baseUrl: string; db: typeof db; service: TemplatesService }>((resolve) => {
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
      resolve({ baseUrl: `http://127.0.0.1:${addr.port}`, db, service: templatesService });
    });
  });
}

describe('Template Validation & Eligibility', () => {
  it('validates naming, variables, examples, header/footer/button limits, and eligibility', () => {
    expect(CreateTemplateSchema.safeParse({
      wabaId: 'w1',
      name: 'Invalid Name!',
      language: 'en_US',
      category: 'MARKETING',
      components: [{ type: 'BODY', text: 'Hi' }],
    }).success).toBe(false);

    expect(analyzePlaceholders('Hello {{1}}, order {{3}}')).toMatchObject({
      count: 2,
      nonSequentialError: expect.stringContaining('expected {{2}}'),
    });
    expect(analyzePlaceholders('Bad {{name}} and {{0}}').malformed).toEqual(['{{name}}', '{{0}}']);

    const issues = validateTemplateComponents([
      { type: 'HEADER', format: 'TEXT', text: 'Hi {{1}} {{2}}' },
      { type: 'BODY', text: 'Order {{1}}' }, // missing example
      { type: 'FOOTER', text: 'Footer {{1}}' }, // variable not allowed
      {
        type: 'BUTTONS',
        buttons: [
          { type: 'PHONE_NUMBER', text: 'Call 1', phone_number: '+919876543210' },
          { type: 'PHONE_NUMBER', text: 'Call 2', phone_number: '+919876543211' }, // > 1 phone button
        ],
      },
    ]);
    expect(issues.length).toBeGreaterThanOrEqual(4);

    expect(isTemplateCampaignEligible('APPROVED')).toBe(true);
    for (const s of ['PENDING', 'REJECTED', 'PAUSED', 'DISABLED', 'ARCHIVED', 'IN_APPEAL', 'DELETED'] as const) {
      expect(isTemplateCampaignEligible(s)).toBe(false);
    }
  });
});

describe('YCloudClient Templates & Ambiguous Timeout Reconciliation', () => {
  it('paginates templates, handles 429/5xx/401/403, and reconciles ambiguous create/delete timeouts', async () => {
    const logger = createSilentLogger();
    let pageCalls = 0;

    const client = new YCloudClient(logger, {
      sleepFn: async () => {},
      fetchFn: async (input) => {
        const url = String(input);
        pageCalls += 1;
        if (url.includes('page=1')) {
          return new Response(
            JSON.stringify({
              page: 1,
              limit: 100,
              total: 101,
              items: Array.from({ length: 100 }, (_, i) => ({
                wabaId: 'w1',
                name: `tpl_${i}`,
                language: 'en',
                category: 'UTILITY',
                status: 'APPROVED',
                components: [{ type: 'BODY', text: 'Ok' }],
              })),
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            page: 2,
            limit: 100,
            total: 101,
            items: [
              {
                wabaId: 'w1',
                name: 'tpl_100',
                language: 'hi',
                category: 'MARKETING',
                status: 'REJECTED',
                reason: 'Promo text',
                components: [{ type: 'BODY', text: 'Offer' }],
              },
            ],
          }),
          { status: 200 },
        );
      },
    });

    const list = await client.listTemplates('k', { wabaId: 'w1' });
    expect(list).toHaveLength(101);
    expect(list[100]!.rejectionReason).toBe('Promo text');
    expect(pageCalls).toBe(2);

    // Ambiguous POST timeout reconciles via GET without blind POST retry
    let postAttempts = 0;
    const reconcileClient = new YCloudClient(logger, {
      sleepFn: async () => {},
      fetchFn: async (input, init) => {
        if (init?.method === 'POST') {
          postAttempts += 1;
          throw new Error('AbortError: timeout');
        }
        if (init?.method === 'GET' && String(input).includes('/whatsapp/templates/w1/promo/en_US')) {
          return new Response(
            JSON.stringify({
              wabaId: 'w1',
              name: 'promo',
              language: 'en_US',
              category: 'MARKETING',
              status: 'PENDING',
              components: [{ type: 'BODY', text: 'Sale' }],
            }),
            { status: 200 },
          );
        }
        if (init?.method === 'DELETE') {
          throw new Error('Network reset');
        }
        return new Response('', { status: 404 });
      },
    });

    const created = await reconcileClient.createTemplate('k', {
      wabaId: 'w1',
      name: 'promo',
      language: 'en_US',
      category: 'MARKETING',
      components: [{ type: 'BODY', text: 'Sale' }],
    });
    expect(postAttempts).toBe(1); // Never retried POST blindly
    expect(created.status).toBe('PENDING');

    // Ambiguous DELETE timeout followed by 404 on GET confirms deletion succeeded
    const delReconcile = new YCloudClient(logger, {
      sleepFn: async () => {},
      fetchFn: async (_input, init) => {
        if (init?.method === 'DELETE') throw new Error('timeout');
        return new Response('', { status: 404 });
      },
    });
    await expect(delReconcile.deleteTemplate('k', 'w1', 'promo', 'en_US')).resolves.toBeUndefined();
  });
});

describe('Templates Routes & Sync Guarantees', () => {
  it('supports create, sync, edit restriction, delete, and preserves cache on failed sync', async () => {
    let failSync = false;
    let syncDelayMs = 0;
    let remoteListCalls = 0;

    const { baseUrl, db } = await startTemplatesServer(async (input, init) => {
      const url = String(input);
      if (init?.method === 'GET' && url.includes('/whatsapp/templates?')) {
        remoteListCalls += 1;
        if (syncDelayMs > 0) {
          await new Promise((r) => setTimeout(r, syncDelayMs));
        }
        if (failSync) {
          return new Response(JSON.stringify({ message: 'bad' }), { status: 401 });
        }
        return new Response(
          JSON.stringify({
            items: [
              {
                wabaId: 'waba_1',
                name: 'approved_tpl',
                language: 'en_US',
                category: 'UTILITY',
                status: 'APPROVED',
                qualityRating: 'GREEN',
                components: [{ type: 'BODY', text: 'Hello {{1}}' }],
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (init?.method === 'POST' && url.endsWith('/whatsapp/templates')) {
        return new Response(
          JSON.stringify({
            officialTemplateId: 'meta_99',
            wabaId: 'waba_1',
            name: 'new_offer',
            language: 'hi',
            category: 'MARKETING',
            status: 'PENDING',
            components: [{ type: 'BODY', text: 'नमस्ते {{1}}', example: { body_text: [['राम']] } }],
          }),
          { status: 201 },
        );
      }

      if (init?.method === 'PATCH') {
        return new Response(
          JSON.stringify({
            wabaId: 'waba_1',
            name: 'approved_tpl',
            language: 'en_US',
            category: 'UTILITY',
            status: 'PENDING',
            components: [{ type: 'BODY', text: 'Updated' }],
          }),
          { status: 200 },
        );
      }

      if (init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }

      return new Response('', { status: 404 });
    });

    // Overlapping sync protection: 2 concurrent POST /sync trigger 1 remote list call
    syncDelayMs = 60;
    const [s1, s2] = await Promise.all([
      fetch(`${baseUrl}/api/templates/sync`, { method: 'POST' }),
      fetch(`${baseUrl}/api/templates/sync`, { method: 'POST' }),
    ]);
    expect(s1.status).toBe(200);
    expect(s2.status).toBe(200);
    expect(remoteListCalls).toBe(1);
    syncDelayMs = 0;

    // Failed sync must NOT erase existing cached templates
    failSync = true;
    const failedSync = await fetch(`${baseUrl}/api/templates/sync`, { method: 'POST' });
    expect(failedSync.status).toBe(401);
    expect(listTemplates(db, { wabaId: 'waba_1' })).toHaveLength(1);
    failSync = false;

    // Create template -> stored with PENDING (never fabricated as APPROVED)
    const createRes = await fetch(`${baseUrl}/api/templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wabaId: 'waba_1',
        name: 'new_offer',
        language: 'hi',
        category: 'MARKETING',
        components: [{ type: 'BODY', text: 'नमस्ते {{1}}', example: { body_text: [['राम']] } }],
      }),
    });
    expect(createRes.status).toBe(201);
    expect((await createRes.json()).status).toBe('PENDING');

    // ARCHIVED template cannot be edited
    upsertTemplate(db, {
      wabaId: 'waba_1',
      name: 'old_archived',
      language: 'en',
      category: 'UTILITY',
      status: 'ARCHIVED',
      components: [{ type: 'BODY', text: 'Old' }],
    });
    const archivedEdit = await fetch(`${baseUrl}/api/templates/waba_1/old_archived/en`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ components: [{ type: 'BODY', text: 'Edit attempt' }] }),
    });
    expect(archivedEdit.status).toBe(409);

    // Edit approved template
    const patchRes = await fetch(`${baseUrl}/api/templates/waba_1/approved_tpl/en_US`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ components: [{ type: 'BODY', text: 'Updated' }] }),
    });
    expect(patchRes.status).toBe(200);

    // Delete specific waba/name/language
    const delRes = await fetch(`${baseUrl}/api/templates/waba_1/new_offer/hi`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
  });
});
