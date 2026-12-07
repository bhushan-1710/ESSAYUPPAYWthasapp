import type { DatabaseSync } from 'node:sqlite';
import type { EnvConfig } from '@eassyupaay/shared';
import { Router } from 'express';
import { checkHealth } from '../services/healthService.js';

export function createHealthRouter(db: DatabaseSync, environment: EnvConfig['NODE_ENV']): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const health = checkHealth(db, environment);
    const statusCode = health.status === 'ok' ? 200 : 503;
    res.status(statusCode).json(health);
  });

  return router;
}
