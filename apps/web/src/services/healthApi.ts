import { HealthResponseSchema, type HealthResponse } from '@eassyupaay/shared';

export async function fetchHealthStatus(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch('/api/health', { signal });
  const payload: unknown = await response.json();
  return HealthResponseSchema.parse(payload);
}
