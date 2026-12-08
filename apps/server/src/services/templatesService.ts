import type { DatabaseSync } from 'node:sqlite';
import {
  getEncryptedCredential,
  getLastTemplateSyncTime,
  getSettings,
  getTemplate,
  listTemplates,
  markTemplateDeleted,
  syncTemplatesForWaba,
  upsertTemplate,
} from '@eassyupaay/database';
import {
  isTemplateCampaignEligible,
  validateTemplateComponents,
  type CreateTemplateDto,
  type TemplateListQuery,
  type TemplateListResponse,
  type TemplateSyncResponse,
  type UpdateTemplateDto,
  type WhatsAppTemplate,
} from '@eassyupaay/shared';
import { AppError } from '../middleware/errorHandler.js';
import type { Logger } from '../utils/logger.js';
import type { CredentialStore } from './credentialStore.js';
import type { YCloudClient } from './ycloudClient.js';

const EDITABLE_STATUSES = new Set(['APPROVED', 'REJECTED', 'PAUSED']);

export class TemplatesService {
  private inFlightSync: Promise<TemplateSyncResponse> | null = null;

  constructor(
    private readonly db: DatabaseSync,
    private readonly credentialStore: CredentialStore,
    private readonly ycloudClient: YCloudClient,
    private readonly logger: Logger,
  ) {}

  private async requireApiKey(): Promise<string> {
    const blob = getEncryptedCredential(this.db, 'ycloud_api_key');
    if (!blob) {
      throw new AppError(
        400,
        'API_KEY_MISSING',
        'No YCloud API key is configured. Please configure it in Settings.',
      );
    }
    return this.credentialStore.decrypt(blob);
  }

  private resolveWabaId(explicitWabaId?: string): string {
    const wabaId = explicitWabaId?.trim() || getSettings(this.db).selectedWabaId;
    if (!wabaId) {
      throw new AppError(
        400,
        'WABA_NOT_SELECTED',
        'Select a WhatsApp Business Account in Settings before managing templates.',
      );
    }
    return wabaId;
  }

  listCachedTemplates(query: TemplateListQuery = {}): TemplateListResponse {
    const items = listTemplates(this.db, query);
    const lastSyncedAt = getLastTemplateSyncTime(this.db, query.wabaId);
    return {
      items,
      total: items.length,
      lastSyncedAt,
    };
  }

  async getTemplateDetail(
    wabaId: string,
    name: string,
    language: string,
  ): Promise<WhatsAppTemplate> {
    const cached = getTemplate(this.db, wabaId, name, language);
    if (cached) {
      return cached;
    }

    const blob = getEncryptedCredential(this.db, 'ycloud_api_key');
    if (!blob) {
      throw new AppError(404, 'NOT_FOUND', `Template ${name} (${language}) not found`);
    }

    const apiKey = await this.credentialStore.decrypt(blob);
    const remote = await this.ycloudClient.getTemplate(apiKey, wabaId, name, language);
    return upsertTemplate(this.db, remote, new Date().toISOString());
  }

  isEligibleForCampaign(template: WhatsAppTemplate): boolean {
    return isTemplateCampaignEligible(template.status);
  }

  async syncTemplates(explicitWabaId?: string): Promise<TemplateSyncResponse> {
    if (this.inFlightSync) {
      return this.inFlightSync;
    }

    const run = (async () => {
      const wabaId = this.resolveWabaId(explicitWabaId);
      const apiKey = await this.requireApiKey();
      const syncedAt = new Date().toISOString();

      // Failed sync leaves existing cached templates untouched
      const remoteTemplates = await this.ycloudClient.listTemplates(apiKey, { wabaId });
      const { synced, markedDeleted } = syncTemplatesForWaba(
        this.db,
        wabaId,
        remoteTemplates,
        syncedAt,
      );

      this.logger.info('Templates synchronized', { wabaId, synced, markedDeleted });
      return { synced, markedDeleted, lastSyncedAt: syncedAt };
    })();

    this.inFlightSync = run;
    try {
      return await run;
    } finally {
      this.inFlightSync = null;
    }
  }

  async runStartupOrPeriodicSync(): Promise<void> {
    const blob = getEncryptedCredential(this.db, 'ycloud_api_key');
    const settings = getSettings(this.db);
    if (!blob || !settings.selectedWabaId) {
      return;
    }
    try {
      await this.syncTemplates(settings.selectedWabaId);
    } catch (err) {
      this.logger.warn('Background template sync skipped/failed; local cache preserved', {
        message: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  }

  startPeriodicSync(intervalMs: number = 5 * 60 * 1000): () => void {
    const timer = setInterval(() => {
      void this.runStartupOrPeriodicSync();
    }, intervalMs);
    timer.unref();
    return () => clearInterval(timer);
  }

  async createTemplate(dto: CreateTemplateDto): Promise<WhatsAppTemplate> {
    const issues = validateTemplateComponents(dto.components);
    if (issues.length > 0) {
      throw new AppError(400, 'TEMPLATE_VALIDATION_ERROR', issues[0]!.message, issues);
    }

    const apiKey = await this.requireApiKey();
    const created = await this.ycloudClient.createTemplate(apiKey, dto);
    return upsertTemplate(this.db, created, new Date().toISOString());
  }

  async updateTemplate(
    wabaId: string,
    name: string,
    language: string,
    dto: UpdateTemplateDto,
  ): Promise<WhatsAppTemplate> {
    const cached = getTemplate(this.db, wabaId, name, language);
    if (cached && cached.status && !EDITABLE_STATUSES.has(cached.status)) {
      throw new AppError(
        409,
        'TEMPLATE_NOT_EDITABLE',
        `Templates in ${cached.status} status cannot be edited. Only APPROVED, REJECTED, and PAUSED templates can be edited.`,
      );
    }

    const issues = validateTemplateComponents(dto.components);
    if (issues.length > 0) {
      throw new AppError(400, 'TEMPLATE_VALIDATION_ERROR', issues[0]!.message, issues);
    }

    const apiKey = await this.requireApiKey();
    const updated = await this.ycloudClient.updateTemplate(apiKey, wabaId, name, language, dto);
    return upsertTemplate(this.db, updated, new Date().toISOString());
  }

  async deleteTemplate(wabaId: string, name: string, language: string): Promise<void> {
    const apiKey = await this.requireApiKey();
    await this.ycloudClient.deleteTemplate(apiKey, wabaId, name, language);
    markTemplateDeleted(this.db, wabaId, name, language);
  }
}
