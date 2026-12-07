import { randomUUID } from 'node:crypto';
import {
  YCloudBalanceSchema,
  YCloudPhoneNumberSchema,
  YCloudWabaSchema,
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

function createPaginatedSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    offset: z.number().int().nonnegative().optional(),
    limit: z.number().int().positive().optional(),
    length: z.number().int().nonnegative().optional(),
    total: z.number().int().nonnegative().optional(),
    items: z.array(itemSchema),
  });
}

const WabaPageSchema = createPaginatedSchema(YCloudWabaSchema);
const PhonePageSchema = createPaginatedSchema(YCloudPhoneNumberSchema);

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

  private async getJson<T>(
    path: string,
    apiKey: string,
    schema: z.ZodType<T>,
  ): Promise<T> {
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

      if (response.status === 401) {
        throw new AppError(401, 'YCLOUD_UNAUTHORIZED', 'YCloud API key is invalid or unauthorized');
      }
      if (response.status === 403) {
        throw new AppError(403, 'YCLOUD_FORBIDDEN', 'YCloud API key lacks required permissions');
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
        const ycloudReqId = response.headers.get('x-request-id') ?? undefined;
        this.logger.warn('YCloud unexpected HTTP status', {
          correlationId,
          ycloudReqId,
          path,
          statusCode: response.status,
        });
        throw new AppError(502, 'YCLOUD_ERROR', 'YCloud API request failed');
      }

      let rawJson: unknown;
      try {
        rawJson = await response.json();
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

      return parsed.data;
    }

    throw new AppError(502, 'YCLOUD_UNAVAILABLE', 'YCloud request failed');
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
}
