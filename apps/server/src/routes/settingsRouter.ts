import type { DatabaseSync } from 'node:sqlite';
import {
  getEncryptedCredential,
  getSettings,
  saveEncryptedCredential,
  updateSettings,
} from '@eassyupaay/database';
import { SaveCredentialSchema, UpdateSettingsSchema } from '@eassyupaay/shared';
import { Router } from 'express';
import { AppError } from '../middleware/errorHandler.js';
import type { CredentialStore } from '../services/credentialStore.js';
import type { YCloudClient } from '../services/ycloudClient.js';

export function createSettingsRouter(
  db: DatabaseSync,
  credentialStore: CredentialStore,
  ycloudClient: YCloudClient,
): Router {
  const router = Router();

  router.get('/settings', (_req, res) => {
    res.json(getSettings(db));
  });

  router.put('/settings', (req, res) => {
    const parsed = UpdateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid settings payload', parsed.error.flatten());
    }

    const current = getSettings(db);
    const nextWaba =
      parsed.data.selectedWabaId !== undefined ? parsed.data.selectedWabaId : current.selectedWabaId;
    const nextPhone =
      parsed.data.selectedPhoneNumber !== undefined
        ? parsed.data.selectedPhoneNumber
        : current.selectedPhoneNumber;

    if (nextPhone && !nextWaba) {
      throw new AppError(
        400,
        'INVALID_WABA_SELECTION',
        'Select a WhatsApp Business Account before selecting a sender phone number',
      );
    }

    const updated = updateSettings(db, parsed.data);
    res.json(updated);
  });

  router.put('/settings/credentials', async (req, res, next) => {
    try {
      const parsed = SaveCredentialSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid API key format', parsed.error.flatten());
      }

      const encryptedBlob = await credentialStore.encrypt(parsed.data.apiKey).catch((err) => {
        if (err instanceof AppError) throw err;
        throw new AppError(500, 'CREDENTIAL_ENCRYPTION_FAILED', 'Failed to encrypt credential');
      });
      saveEncryptedCredential(db, 'ycloud_api_key', encryptedBlob);
      res.json({ saved: true, hasApiKey: true });
    } catch (err) {
      next(err);
    }
  });

  async function requireApiKey(): Promise<string> {
    const blob = getEncryptedCredential(db, 'ycloud_api_key');
    if (!blob) {
      throw new AppError(
        400,
        'API_KEY_MISSING',
        'No YCloud API key is configured. Please save your API key in Settings first.',
      );
    }
    return credentialStore.decrypt(blob);
  }

  router.post('/ycloud/test-connection', async (_req, res, next) => {
    try {
      const apiKey = await requireApiKey();
      const result = await ycloudClient.testConnection(apiKey);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/ycloud/balance', async (_req, res, next) => {
    try {
      const apiKey = await requireApiKey();
      const balance = await ycloudClient.getWalletBalance(apiKey);
      res.json(balance);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
