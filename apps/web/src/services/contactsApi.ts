import {
  ApiErrorResponseSchema,
  ContactListResponseSchema,
  ContactSchema,
  ImportConfirmResponseSchema,
  ImportValidationReportSchema,
  type Contact,
  type ContactListQuery,
  type ContactListResponse,
  type CreateContactInputDto,
  type ImportColumnMapping,
  type ImportConfirmResponse,
  type ImportValidationReport,
  type UpdateContactInputDto,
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

export async function fetchContacts(
  query: Partial<ContactListQuery>,
  signal?: AbortSignal,
): Promise<ContactListResponse> {
  const params = new URLSearchParams();
  if (query.search) params.set('search', query.search);
  if (query.tag) params.set('tag', query.tag);
  if (query.optedOut) params.set('optedOut', query.optedOut);
  if (query.page) params.set('page', String(query.page));
  if (query.pageSize) params.set('pageSize', String(query.pageSize));

  const response = await fetch(`/api/contacts?${params.toString()}`, { signal });
  return parseJsonOrThrow(response, ContactListResponseSchema);
}

export async function fetchContactTags(signal?: AbortSignal): Promise<string[]> {
  const response = await fetch('/api/contacts/tags', { signal });
  if (!response.ok) {
    throw new Error('Failed to load tags');
  }
  const data = (await response.json()) as { tags: string[] };
  return data.tags;
}

export async function createContactApi(input: CreateContactInputDto): Promise<Contact> {
  const response = await fetch('/api/contacts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(response, ContactSchema);
}

export async function updateContactApi(
  id: number,
  patch: UpdateContactInputDto,
): Promise<Contact> {
  const response = await fetch(`/api/contacts/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow(response, ContactSchema);
}

export async function resubscribeContactApi(id: number, reason: string): Promise<Contact> {
  const response = await fetch(`/api/contacts/${id}/resubscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmed: true, reason }),
  });
  return parseJsonOrThrow(response, ContactSchema);
}

export async function deleteContactApi(id: number): Promise<void> {
  const response = await fetch(`/api/contacts/${id}`, { method: 'DELETE' });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const parsedErr = ApiErrorResponseSchema.safeParse(payload);
    throw new Error(parsedErr.success ? parsedErr.data.error.message : 'Failed to delete contact');
  }
}

export async function previewImportApi(
  file: File,
  mapping?: ImportColumnMapping,
): Promise<ImportValidationReport> {
  const formData = new FormData();
  formData.append('file', file);
  if (mapping?.nameColumn) formData.append('nameColumn', mapping.nameColumn);
  if (mapping?.phoneColumn) formData.append('phoneColumn', mapping.phoneColumn);
  if (mapping?.tagsColumn) formData.append('tagsColumn', mapping.tagsColumn);

  const response = await fetch('/api/contacts/import/preview', {
    method: 'POST',
    body: formData,
  });
  return parseJsonOrThrow(response, ImportValidationReportSchema);
}

export async function confirmImportApi(importToken: string): Promise<ImportConfirmResponse> {
  const response = await fetch('/api/contacts/import/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ importToken }),
  });
  return parseJsonOrThrow(response, ImportConfirmResponseSchema);
}

export function getImportReportDownloadUrl(importToken: string): string {
  return `/api/contacts/import/${encodeURIComponent(importToken)}/report.csv`;
}
