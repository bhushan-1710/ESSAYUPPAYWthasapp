import {
  ApiErrorResponseSchema,
  CampaignDetailResponseSchema,
  CampaignListResponseSchema,
  CampaignPreviewResponseSchema,
  CampaignSchema,
  type Campaign,
  type CampaignDetailResponse,
  type CampaignListQuery,
  type CampaignListResponse,
  type CampaignPreviewRequest,
  type CampaignPreviewResponse,
  type CreateCampaignDto,
  type UpdateCampaignDto,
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

export async function fetchCampaigns(
  query: Partial<CampaignListQuery>,
  signal?: AbortSignal,
): Promise<CampaignListResponse> {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.search) params.set('search', query.search);
  if (query.page) params.set('page', String(query.page));
  if (query.pageSize) params.set('pageSize', String(query.pageSize));

  const response = await fetch(`/api/campaigns?${params.toString()}`, { signal });
  return parseJsonOrThrow(response, CampaignListResponseSchema);
}

export async function fetchCampaignDetail(
  id: number,
  signal?: AbortSignal,
): Promise<CampaignDetailResponse> {
  const response = await fetch(`/api/campaigns/${id}`, { signal });
  return parseJsonOrThrow(response, CampaignDetailResponseSchema);
}

export async function previewCampaignApi(
  req: CampaignPreviewRequest,
): Promise<CampaignPreviewResponse> {
  const response = await fetch('/api/campaigns/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  return parseJsonOrThrow(response, CampaignPreviewResponseSchema);
}

export async function createCampaignApi(dto: CreateCampaignDto): Promise<Campaign> {
  const response = await fetch('/api/campaigns', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dto),
  });
  return parseJsonOrThrow(response, CampaignSchema);
}

export async function updateCampaignApi(
  id: number,
  patch: UpdateCampaignDto,
): Promise<Campaign> {
  const response = await fetch(`/api/campaigns/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow(response, CampaignSchema);
}

export async function deleteCampaignApi(id: number): Promise<void> {
  const response = await fetch(`/api/campaigns/${id}`, { method: 'DELETE' });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const parsedErr = ApiErrorResponseSchema.safeParse(payload);
    throw new Error(parsedErr.success ? parsedErr.data.error.message : 'Failed to delete campaign');
  }
}

export function formatIstDateTime(utcIso: string | null): string {
  if (!utcIso) return '—';
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return utcIso;
  return `${date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`;
}
