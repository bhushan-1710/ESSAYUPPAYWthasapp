import { existsSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import type { EnvConfig } from '@eassyupaay/shared';
import express, { type Express } from 'express';
import { apiNotFoundHandler, createErrorHandler } from './middleware/errorHandler.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { createContactsRouter } from './routes/contactsRouter.js';
import { createHealthRouter } from './routes/healthRouter.js';
import { createSettingsRouter } from './routes/settingsRouter.js';
import { ContactsImportService } from './services/contactsImportService.js';
import {
  WindowsDpapiCredentialStore,
  type CredentialStore,
} from './services/credentialStore.js';
import { YCloudClient } from './services/ycloudClient.js';
import type { Logger } from './utils/logger.js';

export interface AppDependencies {
  db: DatabaseSync;
  env: EnvConfig;
  logger: Logger;
  staticDir?: string;
  importService?: ContactsImportService;
  credentialStore?: CredentialStore;
  ycloudClient?: YCloudClient;
}

export function createApp({
  db,
  env,
  logger,
  staticDir,
  importService,
  credentialStore = new WindowsDpapiCredentialStore(),
  ycloudClient = new YCloudClient(logger),
}: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json());
  app.use(createRequestLogger(logger));

  app.use('/api/health', createHealthRouter(db, env.NODE_ENV));
  app.use('/api/contacts', createContactsRouter(db, importService));
  app.use('/api', createSettingsRouter(db, credentialStore, ycloudClient));
  app.use('/api', apiNotFoundHandler);

  // Serve built React SPA on same origin in production when staticDir exists
  if (staticDir && existsSync(join(staticDir, 'index.html'))) {
    app.use(express.static(staticDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(join(staticDir, 'index.html'));
    });
  }

  app.use(createErrorHandler(logger));

  return app;
}
