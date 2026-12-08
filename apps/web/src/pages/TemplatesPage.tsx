import { useCallback, useEffect, useState } from 'react';
import {
  isTemplateCampaignEligible,
  type TemplateCategory,
  type TemplateStatus,
  type WhatsAppTemplate,
} from '@eassyupaay/shared';
import { TemplateEditor } from '../components/TemplateEditor';
import { fetchSettings } from '../services/settingsApi';
import {
  deleteTemplateApi,
  fetchTemplates,
  syncTemplatesApi,
} from '../services/templatesApi';

const STATUS_BADGE_CLASS: Record<TemplateStatus, string> = {
  APPROVED: 'badge-ok',
  PENDING: 'badge-warn',
  IN_APPEAL: 'badge-warn',
  PAUSED: 'badge-warn',
  REJECTED: 'badge-err',
  DISABLED: 'badge-err',
  ARCHIVED: 'badge-muted',
  DELETED: 'badge-muted',
};

const EDITABLE_STATUSES = new Set<TemplateStatus>(['APPROVED', 'REJECTED', 'PAUSED']);

function extractBodyPreview(template: WhatsAppTemplate): string {
  const body = template.components.find((c) => c.type === 'BODY') as { text?: string } | undefined;
  return body?.text ?? '—';
}

export function TemplatesPage() {
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [selectedWabaId, setSelectedWabaId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'' | TemplateCategory>('');
  const [statusFilter, setStatusFilter] = useState<'' | TemplateStatus>('');
  const [languageFilter, setLanguageFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editorTarget, setEditorTarget] = useState<WhatsAppTemplate | null | undefined>(undefined);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const settings = await fetchSettings(signal);
        setSelectedWabaId(settings.selectedWabaId);
        const listRes = await fetchTemplates(
          {
            wabaId: settings.selectedWabaId ?? undefined,
            search: search.trim() || undefined,
            category: categoryFilter || undefined,
            status: statusFilter || undefined,
            language: languageFilter.trim() || undefined,
          },
          signal,
        );
        setTemplates(listRes.items);
        setLastSyncedAt(listRes.lastSyncedAt);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load templates');
      } finally {
        setLoading(false);
      }
    },
    [search, categoryFilter, statusFilter, languageFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const result = await syncTemplatesApi(selectedWabaId ?? undefined);
      setNotice(
        `Synced ${result.synced} template(s)${result.markedDeleted > 0 ? `, marked ${result.markedDeleted} deleted` : ''}.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Template sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async (tpl: WhatsAppTemplate) => {
    const confirmed = window.confirm(
      `Delete template "${tpl.name}" (${tpl.language}) from YCloud?`,
    );
    if (!confirmed) return;
    setError(null);
    setNotice(null);
    try {
      await deleteTemplateApi(tpl.wabaId, tpl.name, tpl.language);
      setNotice(`Deleted template "${tpl.name}" (${tpl.language}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete template');
    }
  };

  return (
    <section className="card" aria-label="WhatsApp Templates">
      <div className="card-header">
        <div>
          <h2>Message Templates ({templates.length})</h2>
          <p className="subtitle">
            WABA: <strong>{selectedWabaId ?? 'Not selected in Settings'}</strong> · Last synced:{' '}
            {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Never'}
          </p>
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            disabled={syncing || !selectedWabaId}
            onClick={() => void handleSync()}
          >
            {syncing ? 'Syncing…' : 'Sync Templates'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selectedWabaId}
            onClick={() => setEditorTarget(null)}
          >
            + Create Template
          </button>
        </div>
      </div>

      {!selectedWabaId && (
        <div className="info-banner" style={{ marginBottom: '1rem' }}>
          Select a WhatsApp Business Account in <strong>Settings</strong> to sync or create templates.
        </div>
      )}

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

      <div className="filters-bar-4">
        <input
          type="search"
          aria-label="Search templates"
          placeholder="Search template name…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as '' | TemplateCategory)}
        >
          <option value="">All Categories</option>
          <option value="MARKETING">MARKETING</option>
          <option value="UTILITY">UTILITY</option>
          <option value="AUTHENTICATION">AUTHENTICATION</option>
        </select>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as '' | TemplateStatus)}
        >
          <option value="">All Statuses</option>
          <option value="APPROVED">APPROVED</option>
          <option value="PENDING">PENDING</option>
          <option value="REJECTED">REJECTED</option>
          <option value="PAUSED">PAUSED</option>
          <option value="DISABLED">DISABLED</option>
          <option value="ARCHIVED">ARCHIVED</option>
          <option value="IN_APPEAL">IN_APPEAL</option>
          <option value="DELETED">DELETED</option>
        </select>
        <input
          type="text"
          aria-label="Filter by language"
          placeholder="Language (e.g. en_US)"
          value={languageFilter}
          onChange={(e) => setLanguageFilter(e.target.value)}
        />
      </div>

      {loading ? (
        <p className="empty-state">Loading templates…</p>
      ) : templates.length === 0 ? (
        <p className="empty-state">
          No templates found. Sync from YCloud or create a new template to submit for Meta approval.
        </p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Lang</th>
                <th>Category</th>
                <th>Body Preview</th>
                <th>Status</th>
                <th>Quality</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {templates.map((tpl) => {
                const status = tpl.status ?? 'PENDING';
                const canEdit = EDITABLE_STATUSES.has(status);
                const eligible = isTemplateCampaignEligible(status);
                return (
                  <tr key={`${tpl.wabaId}:${tpl.name}:${tpl.language}`}>
                    <td>
                      <div><strong>{tpl.name}</strong></div>
                      {tpl.rejectionReason && (
                        <div className="rejection-text">Reason: {tpl.rejectionReason}</div>
                      )}
                    </td>
                    <td>{tpl.language}</td>
                    <td>{tpl.category}</td>
                    <td className="body-preview-cell">{extractBodyPreview(tpl)}</td>
                    <td>
                      <span className={`badge ${STATUS_BADGE_CLASS[status]}`}>{status}</span>
                      {eligible && <div className="eligible-hint">Campaign Eligible</div>}
                    </td>
                    <td>{tpl.qualityRating ?? '—'}</td>
                    <td>
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={!canEdit}
                          title={
                            canEdit
                              ? 'Edit template'
                              : `${status} templates cannot be edited`
                          }
                          onClick={() => setEditorTarget(tpl)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={status === 'DELETED'}
                          onClick={() => void handleDelete(tpl)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editorTarget !== undefined && selectedWabaId && (
        <TemplateEditor
          wabaId={selectedWabaId}
          template={editorTarget}
          onClose={() => setEditorTarget(undefined)}
          onSaved={(msg) => {
            setEditorTarget(undefined);
            setNotice(msg);
            void loadData();
          }}
        />
      )}
    </section>
  );
}
