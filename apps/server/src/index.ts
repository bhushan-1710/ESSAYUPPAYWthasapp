import { resolve } from 'node:path';
import { openDatabase, runMigrations } from '@eassyupaay/database';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { WindowsDpapiCredentialStore } from './services/credentialStore.js';
import { TemplatesService } from './services/templatesService.js';
import { YCloudClient } from './services/ycloudClient.js';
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

const credentialStore = new WindowsDpapiCredentialStore();
const ycloudClient = new YCloudClient(logger);
const templatesService = new TemplatesService(db, credentialStore, ycloudClient, logger);

const app = createApp({
  db,
  env,
  logger,
  staticDir,
  credentialStore,
  ycloudClient,
  templatesService,
});

let stopPeriodicSync: (() => void) | null = null;

const server = app.listen(env.PORT, env.HOST, () => {
  logger.info('Server listening', {
    url: `http://${env.HOST}:${env.PORT}`,
    environment: env.NODE_ENV,
  });

  if (env.NODE_ENV !== 'test') {
    void templatesService.runStartupOrPeriodicSync();
    stopPeriodicSync = templatesService.startPeriodicSync();
  }
});

function shutdown(signal: string) {
  logger.info('Shutting down server', { signal });
  if (stopPeriodicSync) {
    stopPeriodicSync();
    stopPeriodicSync = null;
  }
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
