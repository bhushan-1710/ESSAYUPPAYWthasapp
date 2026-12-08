import { useCallback, useEffect, useState } from 'react';
import type {
  Campaign,
  CampaignDetailResponse,
  CampaignStatus,
} from '@eassyupaay/shared';
import { CampaignWizard } from '../components/CampaignWizard';
import {
  deleteCampaignApi,
  fetchCampaignDetail,
  fetchCampaigns,
  formatIstDateTime,
} from '../services/campaignsApi';

export function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'' | CampaignStatus>('');
  const [search, setSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showWizard, setShowWizard] = useState(false);
  const [detail, setDetail] = useState<CampaignDetailResponse | null>(null);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchCampaigns(
          {
            status: statusFilter || undefined,
            search: search.trim() || undefined,
          },
          signal,
        );
        setCampaigns(res.items);
        setTotal(res.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load campaigns');
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, search],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const handleViewDetail = async (id: number) => {
    setError(null);
    try {
      const res = await fetchCampaignDetail(id);
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load campaign details');
    }
  };

  const handleDelete = async (c: Campaign) => {
    if (!window.confirm(`Delete prepared campaign "${c.name}"?`)) return;
    setError(null);
    setNotice(null);
    try {
      await deleteCampaignApi(c.id);
      if (detail?.campaign.id === c.id) setDetail(null);
      setNotice(`Deleted campaign "${c.name}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete campaign');
    }
  };

  return (
    <section className="card" aria-label="Campaigns Management">
      <div className="card-header">
        <div>
          <h2>Campaigns ({total})</h2>
          <p className="subtitle">
            Prepare audiences, variable mappings, and frozen snapshots (sending worker enabled in Milestone 5B)
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setShowWizard(true)}>
          + Create Campaign
        </button>
      </div>

      {notice && (
        <div role="status" className="alert alert-success">
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="alert alert-error">
          {error}
        </div>
      )}

      <div className="filters-bar">
        <input
          type="search"
          aria-label="Search campaigns"
          placeholder="Search campaign or template name…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Filter campaigns by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as '' | CampaignStatus)}
        >
          <option value="">All Statuses</option>
          <option value="DRAFT">DRAFT</option>
          <option value="READY">READY</option>
          <option value="SCHEDULED">SCHEDULED</option>
        </select>
      </div>

      {loading ? (
        <p className="empty-state">Loading campaigns…</p>
      ) : campaigns.length === 0 ? (
        <p className="empty-state">
          No campaigns prepared yet. Click "+ Create Campaign" to build your first broadcast.
        </p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Template</th>
                <th>Audience</th>
                <th>Recipients</th>
                <th>Est. Cost</th>
                <th>Scheduled (IST)</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong></td>
                  <td>{c.templateName} ({c.templateLanguage})</td>
                  <td>{c.audienceType}</td>
                  <td>{c.estimatedRecipientCount}</td>
                  <td>
                    {c.estimatedCost !== null && c.currency
                      ? `${c.estimatedCost} ${c.currency}`
                      : 'Unavailable'}
                  </td>
                  <td>{formatIstDateTime(c.scheduledAt)}</td>
                  <td><span className="badge badge-warn">{c.status}</span></td>
                  <td>
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void handleViewDetail(c.id)}
                      >
                        Details
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => void handleDelete(c)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <div className="editor-section" style={{ marginTop: '1.25rem' }}>
          <div className="card-header">
            <div>
              <h3>{detail.campaign.name} — Frozen Recipients ({detail.recipientsTotal})</h3>
              <p className="subtitle">
                Status: {detail.campaign.status} · Sender: {detail.campaign.senderPhoneNumber} ·
                Scheduled: {formatIstDateTime(detail.campaign.scheduledAt)}
              </p>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setDetail(null)}>
              Close Details
            </button>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name Snapshot</th>
                  <th>Phone Snapshot</th>
                  <th>Rendered Message</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {detail.recipients.map((r) => (
                  <tr key={r.id}>
                    <td>{r.recipientNameSnapshot}</td>
                    <td>{r.recipientPhoneSnapshot}</td>
                    <td className="body-preview-cell">{r.renderedMessageSnapshot}</td>
                    <td><span className="badge badge-muted">{r.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showWizard && (
        <CampaignWizard
          onClose={() => setShowWizard(false)}
          onCreated={(msg) => {
            setShowWizard(false);
            setNotice(msg);
            void loadData();
          }}
        />
      )}
    </section>
  );
}
