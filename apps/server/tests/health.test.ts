import type { AddressInfo } from 'node:net';
import { openDatabase, runMigrations } from '@eassyupaay/database';
import { ApiErrorResponseSchema, HealthResponseSchema } from '@eassyupaay/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createLogger } from '../src/utils/logger.js';

const serversToClose: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (serversToClose.length > 0) {
    const close = serversToClose.pop();
    if (close) {
      await close();
    }
  }
});

function startTestServer() {
  const db = openDatabase(':memory:');
  runMigrations(db);
  const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' });
  const logger = createLogger('error');
  const app = createApp({ db, env, logger });

  return new Promise<{ baseUrl: string; db: typeof db }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      serversToClose.push(
        () =>
          new Promise<void>((res, rej) => {
            server.close((err) => {
              try {
                db.close();
              } catch {
                // ignore if already closed in test
              }
              if (err) rej(err);
              else res();
            });
          }),
      );
      resolve({ baseUrl: `http://127.0.0.1:${address.port}`, db });
    });
  });
}

describe('Server Config & Health Endpoint', () => {
  it('loads valid environment defaults and rejects invalid values', () => {
    const env = loadEnv({});
    expect(env.HOST).toBe('127.0.0.1');
    expect(env.PORT).toBe(3001);
    expect(() => loadEnv({ PORT: 'not-a-number' })).toThrow('Invalid environment configuration');
  });

  it('GET /api/health returns 200 and a valid HealthResponse', async () => {
    const { baseUrl } = await startTestServer();
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);

    const json = await response.json();
    const parsed = HealthResponseSchema.parse(json);
    expect(parsed.status).toBe('ok');
    expect(parsed.database).toEqual({ status: 'connected', appliedMigrations: 5 });
  });

  it('GET /api/health returns 503 degraded when database is unavailable', async () => {
    const { baseUrl, db } = await startTestServer();
    db.close();

    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(503);

    const parsed = HealthResponseSchema.parse(await response.json());
    expect(parsed.status).toBe('degraded');
    expect(parsed.database.status).toBe('disconnected');
  });

  it('returns consistent ApiErrorResponse for unknown API routes', async () => {
    const { baseUrl } = await startTestServer();
    const response = await fetch(`${baseUrl}/api/does-not-exist`);
    expect(response.status).toBe(404);

    const parsed = ApiErrorResponseSchema.parse(await response.json());
    expect(parsed.error.code).toBe('NOT_FOUND');
  });
});
