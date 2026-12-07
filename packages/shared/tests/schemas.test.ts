import { describe, expect, it } from 'vitest';
import { ApiErrorResponseSchema, EnvSchema, HealthResponseSchema } from '../src/index.js';

describe('Shared Zod Schemas', () => {
  it('validates a valid HealthResponse', () => {
    const parsed = HealthResponseSchema.parse({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptimeSeconds: 12.5,
      environment: 'development',
      database: { status: 'connected', appliedMigrations: 1 },
    });
    expect(parsed.status).toBe('ok');
    expect(parsed.database.appliedMigrations).toBe(1);
  });

  it('rejects an invalid HealthResponse', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'unknown',
      timestamp: 'not-a-date',
    });
    expect(result.success).toBe(false);
  });

  it('validates an ApiErrorResponse', () => {
    const parsed = ApiErrorResponseSchema.parse({
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' },
    });
    expect(parsed.error.code).toBe('INTERNAL_ERROR');
  });

  it('applies safe development defaults in EnvSchema', () => {
    const env = EnvSchema.parse({});
    expect(env).toEqual({
      NODE_ENV: 'development',
      PORT: 3001,
      HOST: '127.0.0.1',
      DATABASE_PATH: './data/eassyupaay.sqlite',
      LOG_LEVEL: 'info',
    });
  });

  it('rejects invalid PORT in EnvSchema', () => {
    expect(EnvSchema.safeParse({ PORT: '99999' }).success).toBe(false);
    expect(EnvSchema.safeParse({ PORT: 'abc' }).success).toBe(false);
  });
});
