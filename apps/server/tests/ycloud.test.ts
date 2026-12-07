import type { AddressInfo } from 'node:net';
import { openDatabase, runMigrations } from '@eassyupaay/database';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { WindowsDpapiCredentialStore, type CredentialStore } from '../src/services/credentialStore.js';
import { YCloudClient } from '../src/services/ycloudClient.js';
import type { Logger } from '../src/utils/logger.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

function createCapturingLogger(): { logger: Logger; logs: string[] } {
  const logs: string[] = [];
  const push = (level: string, msg: string, meta?: Record<string, unknown>) => {
    logs.push(JSON.stringify({ level, msg, ...meta }));
  };
  return {
    logs,
    logger: {
      debug: (m, meta) => push('debug', m, meta),
      info: (m, meta) => push('info', m, meta),
      warn: (m, meta) => push('warn', m, meta),
      error: (m, meta) => push('error', m, meta),
    },
  };
}

function startTestServer(fetchFn: typeof fetch, credentialStore?: CredentialStore) {
  const db = openDatabase(':memory:');
  runMigrations(db);
  const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' });
  const { logger, logs } = createCapturingLogger();
  const ycloudClient = new YCloudClient(logger, {
    fetchFn,
    sleepFn: async () => {},
  });
  const app = createApp({
    db,
    env,
    logger,
    credentialStore,
    ycloudClient,
  });

  return new Promise<{ baseUrl: string; db: typeof db; logs: string[] }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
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
      resolve({ baseUrl: `http://127.0.0.1:${address.port}`, db, logs });
    });
  });
}

describe('Windows DPAPI Credential Store', () => {
  it('encrypts and decrypts credentials on Windows and rejects corrupted blobs', async () => {
    if (process.platform !== 'win32') return;
    const store = new WindowsDpapiCredentialStore();
    const secret = 'yc_live_secret_key_1234567890';
    const encrypted = await store.encrypt(secret);
    expect(encrypted).not.toContain(secret);
    expect(await store.decrypt(encrypted)).toBe(secret);

    await expect(store.decrypt('not-valid-dpapi-blob!!!')).rejects.toThrow();
    await expect(store.encrypt('')).rejects.toThrow();
  });
});

describe('YCloudClient Retries, Pagination & Validation', () => {
  it('handles pagination, 429 Retry-After, 5xx retries, and refuses to retry 401/403', async () => {
    const { logger } = createCapturingLogger();
    let calls = 0;

    // 429 then 500 then 200 paginated WABA list
    const client = new YCloudClient(logger, {
      sleepFn: async () => {},
      fetchFn: async (input) => {
        calls += 1;
        const url = String(input);
        if (calls === 1) {
          return new Response(JSON.stringify({ message: 'rate limit' }), {
            status: 429,
            headers: { 'retry-after': '0' },
          });
        }
        if (calls === 2) {
          return new Response('upstream error', { status: 502 });
        }
        if (url.includes('offset=0')) {
          return new Response(
            JSON.stringify({
              offset: 0,
              limit: 50,
              total: 51,
              items: Array.from({ length: 50 }, (_, i) => ({ id: `waba_${i}` })),
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            offset: 50,
            limit: 50,
            total: 51,
            items: [{ id: 'waba_50', name: 'Anand Quality' }],
          }),
          { status: 200 },
        );
      },
    });

    const wabas = await client.listWhatsAppAccounts('secret-key');
    expect(wabas).toHaveLength(51);
    expect(calls).toBe(4);

    // 401 and 403 must NOT retry
    let authCalls = 0;
    const authClient = new YCloudClient(logger, {
      sleepFn: async () => {},
      fetchFn: async () => {
        authCalls += 1;
        return new Response(JSON.stringify({ message: 'bad key' }), { status: 401 });
      },
    });
    await expect(authClient.getWalletBalance('bad')).rejects.toMatchObject({ statusCode: 401 });
    expect(authCalls).toBe(1);

    let forbiddenCalls = 0;
    const forbiddenClient = new YCloudClient(logger, {
      sleepFn: async () => {},
      fetchFn: async () => {
        forbiddenCalls += 1;
        return new Response(JSON.stringify({ message: 'forbidden' }), { status: 403 });
      },
    });
    await expect(forbiddenClient.getWalletBalance('bad')).rejects.toMatchObject({ statusCode: 403 });
    expect(forbiddenCalls).toBe(1);
  });

  it('rejects invalid response payloads, network timeouts, and exhausted 5xx retries', async () => {
    const { logger } = createCapturingLogger();

    const invalidPayloadClient = new YCloudClient(logger, {
      sleepFn: async () => {},
      fetchFn: async () => new Response(JSON.stringify({ wrong: 'shape' }), { status: 200 }),
    });
    await expect(invalidPayloadClient.getWalletBalance('k')).rejects.toMatchObject({
      statusCode: 502,
      code: 'YCLOUD_INVALID_RESPONSE',
    });

    let netCalls = 0;
    const timeoutClient = new YCloudClient(logger, {
      sleepFn: async () => {},
      fetchFn: async () => {
        netCalls += 1;
        throw new Error('ETIMEDOUT');
      },
    });
    await expect(timeoutClient.getWalletBalance('k')).rejects.toMatchObject({
      statusCode: 502,
      code: 'YCLOUD_UNAVAILABLE',
    });
    expect(netCalls).toBe(3);
  });
});

describe('Settings & YCloud Routes', () => {
  it('saves encrypted key, tests connection, fetches balance, and never leaks secrets', async () => {
    const secretKey = 'yc_super_secret_test_key_9999';
    const fakeStore: CredentialStore = {
      encrypt: async (p) => `ENC(${p})`,
      decrypt: async (c) => c.slice(4, -1),
    };

    const { baseUrl, logs } = await startTestServer(async (input) => {
      const url = String(input);
      if (url.includes('/whatsapp/businessAccounts')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'waba_1', name: 'Anand Quality' }] }),
          { status: 200 },
        );
      }
      if (url.includes('/whatsapp/phoneNumbers')) {
        return new Response(
          JSON.stringify({
            items: [{ phoneNumber: '+919876543210', wabaId: 'waba_1', verifiedName: 'Anand' }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/balance')) {
        return new Response(JSON.stringify({ amount: 500.25, currency: 'INR' }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }, fakeStore);

    // Missing API key
    const missingRes = await fetch(`${baseUrl}/api/ycloud/test-connection`, { method: 'POST' });
    expect(missingRes.status).toBe(400);

    // Save credential
    const saveKeyRes = await fetch(`${baseUrl}/api/settings/credentials`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: secretKey }),
    });
    expect(saveKeyRes.status).toBe(200);
    const saveKeyJson = await saveKeyRes.json();
    expect(saveKeyJson).toEqual({ saved: true, hasApiKey: true });

    // GET /api/settings must never include raw key
    const settingsRes = await fetch(`${baseUrl}/api/settings`);
    const settingsText = await settingsRes.text();
    expect(settingsText).not.toContain(secretKey);

    // Test connection
    const connRes = await fetch(`${baseUrl}/api/ycloud/test-connection`, { method: 'POST' });
    expect(connRes.status).toBe(200);
    const connJson = (await connRes.json()) as {
      connected: boolean;
      wabaAccounts: Array<{ id: string }>;
      phoneNumbers: Array<{ phoneNumber: string }>;
    };
    expect(connJson.connected).toBe(true);
    expect(connJson.wabaAccounts[0]!.id).toBe('waba_1');
    expect(connJson.phoneNumbers[0]!.phoneNumber).toBe('+919876543210');

    // Balance
    const balRes = await fetch(`${baseUrl}/api/ycloud/balance`);
    expect(balRes.status).toBe(200);
    expect(await balRes.json()).toEqual({ amount: 500.25, currency: 'INR' });

    // Selecting phone without WABA rejected
    const badWaba = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedPhoneNumber: '+919876543210' }),
    });
    expect(badWaba.status).toBe(400);

    // Logs must never contain the secret key
    expect(logs.join('\n')).not.toContain(secretKey);
  });

  it('never leaks secrets on failed credential save or failed YCloud 401/403 authentication', async () => {
    const secretKey = 'yc_leak_check_secret_0000';
    const failingStore: CredentialStore = {
      encrypt: async () => {
        throw new Error(`DPAPI failed for ${secretKey}`);
      },
      decrypt: async () => secretKey,
    };

    const { baseUrl, logs } = await startTestServer(
      async () => new Response(JSON.stringify({ message: `Invalid ${secretKey}` }), { status: 401 }),
      failingStore,
    );

    const failSave = await fetch(`${baseUrl}/api/settings/credentials`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: secretKey }),
    });
    expect(failSave.status).toBe(500);
    expect(await failSave.text()).not.toContain(secretKey);

    // Save with working store, then trigger 401 from YCloud
    const okStore: CredentialStore = {
      encrypt: async (p) => `ENC(${p})`,
      decrypt: async (c) => c.slice(4, -1),
    };
    const { baseUrl: url2, logs: logs2 } = await startTestServer(
      async () => new Response(JSON.stringify({ message: `Unauthorized ${secretKey}` }), { status: 401 }),
      okStore,
    );
    await fetch(`${url2}/api/settings/credentials`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: secretKey }),
    });
    const authFail = await fetch(`${url2}/api/ycloud/test-connection`, { method: 'POST' });
    expect(authFail.status).toBe(401);
    expect(await authFail.text()).not.toContain(secretKey);
    expect(logs.join('\n')).not.toContain(secretKey);
    expect(logs2.join('\n')).not.toContain(secretKey);
  });
});
