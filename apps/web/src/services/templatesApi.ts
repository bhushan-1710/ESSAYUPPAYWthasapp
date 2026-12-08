import {
  ApiErrorResponseSchema,
  TemplateListResponseSchema,
  TemplateSyncResponseSchema,
  WhatsAppTemplateSchema,
  type CreateTemplateDto,
  type TemplateListQuery,
  type TemplateListResponse,
  type TemplateSyncResponse,
  type UpdateTemplateDto,
  type WhatsAppTemplate,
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

export async function fetchTemplates(
  query: Partial<TemplateListQuery>,
  signal?: AbortSignal,
): Promise<TemplateListResponse> {
  const params = new URLSearchParams();
  if (query.wabaId) params.set('wabaId', query.wabaId);
  if (query.status) params.set('status', query.status);
  if (query.category) params.set('category', query.category);
  if (query.language) params.set('language', query.language);
  if (query.search) params.set('search', query.search);

  const response = await fetch(`/api/templates?${params.toString()}`, { signal });
  return parseJsonOrThrow(response, TemplateListResponseSchema);
}

export async function syncTemplatesApi(wabaId?: string): Promise<TemplateSyncResponse> {
  const response = await fetch('/api/templates/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(wabaId ? { wabaId } : {}),
  });
  return parseJsonOrThrow(response, TemplateSyncResponseSchema);
}

export async function createTemplateApi(dto: CreateTemplateDto): Promise<WhatsAppTemplate> {
  const response = await fetch('/api/templates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dto),
  });
  return parseJsonOrThrow(response, WhatsAppTemplateSchema);
}

export async function updateTemplateApi(
  wabaId: string,
  name: string,
  language: string,
  dto: UpdateTemplateDto,
): Promise<WhatsAppTemplate> {
  const url = `/api/templates/${encodeURIComponent(wabaId)}/${encodeURIComponent(name)}/${encodeURIComponent(language)}`;
  const response = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dto),
  });
  return parseJsonOrThrow(response, WhatsAppTemplateSchema);
}

export async function deleteTemplateApi(
  wabaId: string,
  name: string,
  language: string,
): Promise<void> {
  const url = `/api/templates/${encodeURIComponent(wabaId)}/${encodeURIComponent(name)}/${encodeURIComponent(language)}`;
  const response = await fetch(url, { method: 'DELETE' });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const parsedErr = ApiErrorResponseSchema.safeParse(payload);
    throw new Error(parsedErr.success ? parsedErr.data.error.message : 'Failed to delete template');
  }
}
