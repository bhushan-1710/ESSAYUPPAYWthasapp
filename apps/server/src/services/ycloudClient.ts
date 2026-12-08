import { randomUUID } from 'node:crypto';
import {
  SyncedTemplateComponentSchema,
  TemplateCategorySchema,
  TemplateQualitySchema,
  TemplateStatusSchema,
  YCloudBalanceSchema,
  YCloudPhoneNumberSchema,
  YCloudWabaSchema,
  type CreateTemplateDto,
  type TemplateListQuery,
  type UpdateTemplateDto,
  type WhatsAppTemplate,
  type YCloudBalance,
  type YCloudConnectionTestResponse,
  type YCloudPhoneNumber,
  type YCloudWaba,
} from '@eassyupaay/shared';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.js';
import type { Logger } from '../utils/logger.js';

const YCLOUD_BASE_URL = 'https://api.ycloud.com/v2';
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;
const MAX_BACKOFF_MS = 4_000;
const PAGE_LIMIT = 50;
const TEMPLATE_PAGE_LIMIT = 100;

function createPaginatedSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    offset: z.number().int().nonnegative().optional(),
    page: z.number().int().positive().optional(),
    limit: z.number().int().positive().optional(),
    length: z.number().int().nonnegative().optional(),
    total: z.number().int().nonnegative().optional(),
    items: z.array(itemSchema),
  });
}

const WabaPageSchema = createPaginatedSchema(YCloudWabaSchema);
const PhonePageSchema = createPaginatedSchema(YCloudPhoneNumberSchema);

const RawYCloudTemplateSchema = z
  .object({
    id: z.string().optional(),
    officialTemplateId: z.string().nullable().optional(),
    wabaId: z.string().min(1),
    name: z.string().min(1),
    language: z.string().min(1),
    category: TemplateCategorySchema,
    subCategory: z.string().nullable().optional(),
    components: z.array(SyncedTemplateComponentSchema).default([]),
    status: TemplateStatusSchema.optional(),
    qualityRating: TemplateQualitySchema.nullable().optional(),
    reason: z.string().nullable().optional(),
    rejectionReason: z.string().nullable().optional(),
    previousCategory: TemplateCategorySchema.nullable().optional(),
    messageSendTtlSeconds: z.number().int().positive().nullable().optional(),
    createTime: z.string().optional(),
    updateTime: z.string().optional(),
  })
  .passthrough();

const TemplatePageSchema = createPaginatedSchema(RawYCloudTemplateSchema);

function mapYCloudTemplate(raw: z.infer<typeof RawYCloudTemplateSchema>): WhatsAppTemplate {
  return {
    officialTemplateId: raw.officialTemplateId ?? raw.id ?? null,
    wabaId: raw.wabaId,
    name: raw.name,
    language: raw.language,
    category: raw.category,
    subCategory: raw.subCategory ?? null,
    components: raw.components,
    status: raw.status ?? 'PENDING',
    qualityRating: raw.qualityRating ?? null,
    rejectionReason: raw.reason ?? raw.rejectionReason ?? null,
    previousCategory: raw.previousCategory ?? null,
    messageSendTtlSeconds: raw.messageSendTtlSeconds ?? null,
    createdAt: raw.createTime,
    updatedAt: raw.updateTime,
  };
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_BACKOFF_MS);
  }
  return null;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface YCloudClientOptions {
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  baseUrl?: string;
}

export class YCloudClient {
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;
  private readonly baseUrl: string;

  constructor(
    private readonly logger: Logger,
    options: YCloudClientOptions = {},
  ) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.baseUrl = options.baseUrl ?? YCLOUD_BASE_URL;
  }

  private mapErrorResponse(response: Response, correlationId: string, path: string): AppError {
    if (response.status === 401) {
      return new AppError(401, 'YCLOUD_UNAUTHORIZED', 'YCloud API key is invalid or unauthorized');
    }
    if (response.status === 403) {
      return new AppError(403, 'YCLOUD_FORBIDDEN', 'YCloud API key lacks required permissions');
    }
    if (response.status === 404) {
      return new AppError(404, 'YCLOUD_NOT_FOUND', 'Requested resource was not found on YCloud');
    }
    if (response.status === 400 || response.status === 422) {
      return new AppError(400, 'YCLOUD_BAD_REQUEST', 'YCloud rejected the request payload');
    }
    if (response.status === 429) {
      return new AppError(
        429,
        'YCLOUD_RATE_LIMITED',
        'YCloud rate limit exceeded. Please try again shortly.',
      );
    }

    const ycloudReqId = response.headers.get('x-request-id') ?? undefined;
    this.logger.warn('YCloud unexpected HTTP status', {
      correlationId,
      ycloudReqId,
      path,
      statusCode: response.status,
    });
    return new AppError(502, 'YCLOUD_ERROR', 'YCloud API request failed');
  }

  private parseJsonResponse<S extends z.ZodTypeAny>(
    rawText: string,
    schema: S,
    correlationId: string,
    path: string,
  ): z.infer<S> {
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText);
    } catch {
      throw new AppError(502, 'YCLOUD_INVALID_RESPONSE', 'YCloud returned invalid JSON');
    }

    const parsed = schema.safeParse(rawJson);
    if (!parsed.success) {
      this.logger.warn('YCloud response failed schema validation', {
        correlationId,
        path,
      });
      throw new AppError(
        502,
        'YCLOUD_INVALID_RESPONSE',
        'YCloud returned an unexpected response format',
      );
    }
    return parsed.data as z.infer<S>;
  }

  private async getJson<S extends z.ZodTypeAny>(
    path: string,
    apiKey: string,
    schema: S,
  ): Promise<z.infer<S>> {
    const correlationId = randomUUID();
    const url = `${this.baseUrl}${path}`;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetchFn(url, {
          method: 'GET',
          headers: {
            'X-API-Key': apiKey,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        const isLast = attempt === MAX_ATTEMPTS;
        this.logger.warn('YCloud network/timeout error', {
          correlationId,
          path,
          attempt,
          message: err instanceof Error ? err.message : 'Network failure',
        });
        if (isLast) {
          throw new AppError(
            502,
            'YCLOUD_UNAVAILABLE',
            'Unable to reach YCloud API. Please check your internet connection.',
          );
        }
        await this.sleepFn(Math.min(200 * 2 ** (attempt - 1), MAX_BACKOFF_MS));
        continue;
      }

      if (response.status === 401 || response.status === 403 || response.status === 404) {
        throw this.mapErrorResponse(response, correlationId, path);
      }

      if (response.status === 429 || response.status >= 500) {
        const isLast = attempt === MAX_ATTEMPTS;
        const ycloudReqId = response.headers.get('x-request-id') ?? undefined;
        this.logger.warn('YCloud transient error', {
          correlationId,
          ycloudReqId,
          path,
          statusCode: response.status,
          attempt,
        });

        if (isLast) {
          if (response.status === 429) {
            throw new AppError(
              429,
              'YCLOUD_RATE_LIMITED',
              'YCloud rate limit exceeded. Please try again shortly.',
            );
          }
          throw new AppError(
            502,
            'YCLOUD_UNAVAILABLE',
            'YCloud service is temporarily unavailable.',
          );
        }

        const retryAfterMs =
          response.status === 429 ? parseRetryAfterMs(response.headers.get('retry-after')) : null;
        const jitter = Math.floor(Math.random() * 100);
        const backoffMs = retryAfterMs ?? Math.min(250 * 2 ** (attempt - 1) + jitter, MAX_BACKOFF_MS);
        await this.sleepFn(backoffMs);
        continue;
      }

      if (!response.ok) {
        throw this.mapErrorResponse(response, correlationId, path);
      }

      const text = await response.text();
      return this.parseJsonResponse(text, schema, correlationId, path);
    }

    throw new AppError(502, 'YCLOUD_UNAVAILABLE', 'YCloud request failed');
  }

  /**
   * Executes a single non-retried mutation request (POST/PATCH/DELETE).
   * Never automatically retries mutations on ambiguous network/timeout failures.
   */
  private async sendMutation(
    method: 'POST' | 'PATCH' | 'DELETE',
    path: string,
    apiKey: string,
    body?: unknown,
  ): Promise<{ status: number; text: string; correlationId: string }> {
    const correlationId = randomUUID();
    const url = `${this.baseUrl}${path}`;

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method,
        headers: {
          'X-API-Key': apiKey,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      this.logger.warn('YCloud mutation network/timeout error', {
        correlationId,
        method,
        path,
        message: err instanceof Error ? err.message : 'Network failure',
      });
      throw new AppError(
        504,
        'YCLOUD_MUTATION_UNCERTAIN',
        'Request to YCloud timed out or lost connection before confirmation.',
      );
    }

    if (!response.ok) {
      const ycloudReqId = response.headers.get('x-request-id') ?? undefined;
      this.logger.warn('YCloud mutation HTTP error', {
        correlationId,
        ycloudReqId,
        method,
        path,
        statusCode: response.status,
      });
      throw this.mapErrorResponse(response, correlationId, path);
    }

    const text = await response.text();
    return { status: response.status, text, correlationId };
  }

  async listWhatsAppAccounts(apiKey: string): Promise<YCloudWaba[]> {
    const all: YCloudWaba[] = [];
    let offset = 0;

    while (true) {
      const page = await this.getJson(
        `/whatsapp/businessAccounts?offset=${offset}&limit=${PAGE_LIMIT}&includeTotal=true`,
        apiKey,
        WabaPageSchema,
      );
      all.push(...page.items);
      if (page.items.length < PAGE_LIMIT || (page.total !== undefined && all.length >= page.total)) {
        break;
      }
      offset += page.items.length;
    }

    return all;
  }

  async listPhoneNumbers(apiKey: string, wabaId?: string): Promise<YCloudPhoneNumber[]> {
    const all: YCloudPhoneNumber[] = [];
    let offset = 0;

    while (true) {
      const params = new URLSearchParams({
        offset: String(offset),
        limit: String(PAGE_LIMIT),
        includeTotal: 'true',
      });
      if (wabaId) {
        params.set('filter.wabaId', wabaId);
      }
      const page = await this.getJson(
        `/whatsapp/phoneNumbers?${params.toString()}`,
        apiKey,
        PhonePageSchema,
      );
      all.push(...page.items);
      if (page.items.length < PAGE_LIMIT || (page.total !== undefined && all.length >= page.total)) {
        break;
      }
      offset += page.items.length;
    }

    return all;
  }

  async getWalletBalance(apiKey: string): Promise<YCloudBalance> {
    return this.getJson('/balance', apiKey, YCloudBalanceSchema);
  }

  async testConnection(apiKey: string): Promise<YCloudConnectionTestResponse> {
    const wabaAccounts = await this.listWhatsAppAccounts(apiKey);
    const phoneNumbers = await this.listPhoneNumbers(apiKey);
    return {
      connected: true,
      wabaAccounts,
      phoneNumbers,
    };
  }

  async listTemplates(
    apiKey: string,
    filter: Pick<TemplateListQuery, 'wabaId' | 'language' | 'status' | 'search'> = {},
  ): Promise<WhatsAppTemplate[]> {
    const all: WhatsAppTemplate[] = [];
    let pageNum = 1;

    while (true) {
      const params = new URLSearchParams({
        page: String(pageNum),
        limit: String(TEMPLATE_PAGE_LIMIT),
        includeTotal: 'true',
      });
      if (filter.wabaId) params.set('filter.wabaId', filter.wabaId);
      if (filter.language) params.set('filter.language', filter.language);
      if (filter.status) params.set('filter.status', filter.status);
      if (filter.search) params.set('filter.name', filter.search);

      const page = await this.getJson(
        `/whatsapp/templates?${params.toString()}`,
        apiKey,
        TemplatePageSchema,
      );
      all.push(...page.items.map(mapYCloudTemplate));

      if (
        page.items.length < TEMPLATE_PAGE_LIMIT ||
        (page.total !== undefined && all.length >= page.total)
      ) {
        break;
      }
      pageNum += 1;
    }

    return all;
  }

  async getTemplate(
    apiKey: string,
    wabaId: string,
    name: string,
    language: string,
  ): Promise<WhatsAppTemplate> {
    const path = `/whatsapp/templates/${encodeURIComponent(wabaId)}/${encodeURIComponent(name)}/${encodeURIComponent(language)}`;
    const raw = await this.getJson(path, apiKey, RawYCloudTemplateSchema);
    return mapYCloudTemplate(raw);
  }

  async createTemplate(apiKey: string, payload: CreateTemplateDto): Promise<WhatsAppTemplate> {
    const path = '/whatsapp/templates';
    try {
      const { text, correlationId } = await this.sendMutation('POST', path, apiKey, payload);
      const raw = this.parseJsonResponse(text, RawYCloudTemplateSchema, correlationId, path);
      return mapYCloudTemplate(raw);
    } catch (err) {
      if (err instanceof AppError && err.code === 'YCLOUD_MUTATION_UNCERTAIN') {
        // Safe reconciliation: check if YCloud created the template before the timeout
        try {
          return await this.getTemplate(apiKey, payload.wabaId, payload.name, payload.language);
        } catch {
          throw new AppError(
            504,
            'YCLOUD_MUTATION_UNCERTAIN',
            'Template submission timed out and could not be verified. Please sync templates before retrying.',
          );
        }
      }
      throw err;
    }
  }

  async updateTemplate(
    apiKey: string,
    wabaId: string,
    name: string,
    language: string,
    payload: UpdateTemplateDto,
  ): Promise<WhatsAppTemplate> {
    const path = `/whatsapp/templates/${encodeURIComponent(wabaId)}/${encodeURIComponent(name)}/${encodeURIComponent(language)}`;
    try {
      const { text, correlationId } = await this.sendMutation('PATCH', path, apiKey, payload);
      const raw = this.parseJsonResponse(text, RawYCloudTemplateSchema, correlationId, path);
      return mapYCloudTemplate(raw);
    } catch (err) {
      if (err instanceof AppError && err.code === 'YCLOUD_MUTATION_UNCERTAIN') {
        throw new AppError(
          504,
          'YCLOUD_MUTATION_UNCERTAIN',
          'Template edit timed out. Please sync templates to check its current state before retrying.',
        );
      }
      throw err;
    }
  }

  async deleteTemplate(
    apiKey: string,
    wabaId: string,
    name: string,
    language: string,
  ): Promise<void> {
    const path = `/whatsapp/templates/${encodeURIComponent(wabaId)}/${encodeURIComponent(name)}/${encodeURIComponent(language)}`;
    try {
      await this.sendMutation('DELETE', path, apiKey);
    } catch (err) {
      if (err instanceof AppError && err.code === 'YCLOUD_MUTATION_UNCERTAIN') {
        // Safe reconciliation: confirm whether deletion already completed on YCloud
        try {
          const existing = await this.getTemplate(apiKey, wabaId, name, language);
          if (existing.status === 'DELETED') {
            return;
          }
        } catch (getErr) {
          if (getErr instanceof AppError && getErr.statusCode === 404) {
            return;
          }
        }
        throw new AppError(
          504,
          'YCLOUD_MUTATION_UNCERTAIN',
          'Template deletion timed out and could not be verified. Please sync templates before retrying.',
        );
      }
      throw err;
    }
  }
}
