import {
  ApiErrorResponseSchema,
  AppSettingsSchema,
  YCloudBalanceSchema,
  YCloudConnectionTestResponseSchema,
  type AppSettings,
  type UpdateSettingsDto,
  type YCloudBalance,
  type YCloudConnectionTestResponse,
} from '@eassyupaay/shared';

async function parseJsonOrThrow<T>(
  response: Response,
  schema: { parse: (val: unknown) => T },
): Promise<T> {
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsedErr = ApiErrorResponseSchema.safeParse(payload);
    if (parsedErr.success) {
      throw new Error(parsedErr.data.error.message);
    }
    throw new Error(`Request failed with status ${response.status}`);
  }
  return schema.parse(payload);
}

export async function fetchSettings(signal?: AbortSignal): Promise<AppSettings> {
  const response = await fetch('/api/settings', { signal });
  return parseJsonOrThrow(response, AppSettingsSchema);
}

export async function updateSettingsApi(patch: UpdateSettingsDto): Promise<AppSettings> {
  const response = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow(response, AppSettingsSchema);
}

export async function saveApiKeyApi(apiKey: string): Promise<{ saved: boolean; hasApiKey: boolean }> {
  const response = await fetch('/api/settings/credentials', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey }),
  });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const parsedErr = ApiErrorResponseSchema.safeParse(payload);
    throw new Error(parsedErr.success ? parsedErr.data.error.message : 'Failed to save API key');
  }
  return (await response.json()) as { saved: boolean; hasApiKey: boolean };
}

export async function testYCloudConnectionApi(): Promise<YCloudConnectionTestResponse> {
  const response = await fetch('/api/ycloud/test-connection', { method: 'POST' });
  return parseJsonOrThrow(response, YCloudConnectionTestResponseSchema);
}

export async function fetchYCloudBalanceApi(): Promise<YCloudBalance> {
  const response = await fetch('/api/ycloud/balance');
  return parseJsonOrThrow(response, YCloudBalanceSchema);
}
