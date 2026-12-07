import { useCallback, useEffect, useState } from 'react';
import type { HealthResponse } from '@eassyupaay/shared';
import { HealthStatusCard } from '../components/HealthStatusCard';
import { fetchHealthStatus } from '../services/healthApi';

export function HealthPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadHealth = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchHealthStatus(signal);
      setHealth(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setHealth(null);
      setError(err instanceof Error ? err.message : 'Unable to reach backend server');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadHealth(controller.signal);
    return () => controller.abort();
  }, [loadHealth]);

  return (
    <HealthStatusCard
      health={health}
      loading={loading}
      error={error}
      onRefresh={() => void loadHealth()}
    />
  );
}
