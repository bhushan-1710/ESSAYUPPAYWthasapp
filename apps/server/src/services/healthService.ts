import type { DatabaseSync } from 'node:sqlite';
import { getDatabaseHealth } from '@eassyupaay/database';
import type { EnvConfig, HealthResponse } from '@eassyupaay/shared';

export function checkHealth(db: DatabaseSync, environment: EnvConfig['NODE_ENV']): HealthResponse {
  try {
    const dbHealth = getDatabaseHealth(db);
    return {
      status: dbHealth.connected ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime() * 100) / 100,
      environment,
      database: {
        status: dbHealth.connected ? 'connected' : 'disconnected',
        appliedMigrations: dbHealth.appliedMigrations,
      },
    };
  } catch {
    return {
      status: 'degraded',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime() * 100) / 100,
      environment,
      database: {
        status: 'disconnected',
        appliedMigrations: 0,
      },
    };
  }
}
