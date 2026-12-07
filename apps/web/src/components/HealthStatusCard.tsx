import type { HealthResponse } from '@eassyupaay/shared';

interface HealthStatusCardProps {
  health: HealthResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function HealthStatusCard({
  health,
  loading,
  error,
  onRefresh,
}: HealthStatusCardProps) {
  const isOk = health?.status === 'ok';

  return (
    <section className="card" aria-label="System Health Status">
      <div className="card-header">
        <div>
          <h2>Backend &amp; Database Connectivity</h2>
          <p className="subtitle">Local API status via /api/health</p>
        </div>
        <button type="button" onClick={onRefresh} disabled={loading} className="btn">
          {loading ? 'Checking…' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div role="alert" className="alert alert-error">
          <strong>Connection Error:</strong> {error}
        </div>
      )}

      {health && (
        <dl className="status-grid">
          <div className="status-item">
            <dt>API Status</dt>
            <dd>
              <span className={`badge ${isOk ? 'badge-ok' : 'badge-warn'}`}>
                {health.status.toUpperCase()}
              </span>
            </dd>
          </div>
          <div className="status-item">
            <dt>Database</dt>
            <dd>{health.database.status}</dd>
          </div>
          <div className="status-item">
            <dt>Applied Migrations</dt>
            <dd>{health.database.appliedMigrations}</dd>
          </div>
          <div className="status-item">
            <dt>Environment</dt>
            <dd>{health.environment}</dd>
          </div>
          <div className="status-item">
            <dt>Uptime</dt>
            <dd>{health.uptimeSeconds}s</dd>
          </div>
          <div className="status-item">
            <dt>Last Checked</dt>
            <dd>{new Date(health.timestamp).toLocaleTimeString()}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
