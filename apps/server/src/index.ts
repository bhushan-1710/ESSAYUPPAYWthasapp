import { resolve } from 'node:path';
import { openDatabase, runMigrations } from '@eassyupaay/database';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createLogger } from './utils/logger.js';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);

const db = openDatabase(env.DATABASE_PATH);
const migrationResult = runMigrations(db);
logger.info('Database ready', {
  databasePath: env.DATABASE_PATH,
  appliedMigrations: migrationResult.totalApplied,
});

const staticDir =
  env.NODE_ENV === 'production'
    ? resolve(import.meta.dirname, '..', '..', 'web', 'dist')
    : undefined;

const app = createApp({ db, env, logger, staticDir });

const server = app.listen(env.PORT, env.HOST, () => {
  logger.info('Server listening', {
    url: `http://${env.HOST}:${env.PORT}`,
    environment: env.NODE_ENV,
  });
});

function shutdown(signal: string) {
  logger.info('Shutting down server', { signal });
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
