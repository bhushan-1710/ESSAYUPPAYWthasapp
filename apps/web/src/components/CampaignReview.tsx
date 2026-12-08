import type {
  CampaignPreparationMode,
  CampaignPreviewResponse,
} from '@eassyupaay/shared';
import { formatIstDateTime } from '../services/campaignsApi';

interface CampaignReviewProps {
  campaignName: string;
  mode: CampaignPreparationMode;
  scheduledAtIst: string;
  preview: CampaignPreviewResponse;
  onModeChange: (mode: CampaignPreparationMode) => void;
  onScheduleChange: (istValue: string) => void;
}

export function CampaignReview({
  campaignName,
  mode,
  scheduledAtIst,
  preview,
  onModeChange,
  onScheduleChange,
}: CampaignReviewProps) {
  const { audienceSummary: sum, costEstimate } = preview;

  return (
    <div className="form-stack">
      <div className="info-banner">
        <strong>Milestone 5A Preparation:</strong> Confirming freezes recipient snapshots and
        variables in SQLite. Actual message sending, test sends, and live execution will be enabled
        in Milestone 5B.
      </div>

      <div className="summary-grid">
        <div className="summary-tile">
          <span>Campaign</span>
          <strong>{campaignName || 'Untitled'}</strong>
        </div>
        <div className="summary-tile">
          <span>Template</span>
          <strong>{preview.template.name}</strong>
          <small>{preview.template.category} · {preview.template.language}</small>
        </div>
        <div className="summary-tile">
          <span>Sender</span>
          <strong>{preview.sender.phoneNumber}</strong>
        </div>
        <div className="summary-tile tile-ok">
          <span>Eligible Recipients</span>
          <strong>{sum.eligibleCount}</strong>
        </div>
        <div className="summary-tile tile-warn">
          <span>Excluded Opt-out / Suppressed</span>
          <strong>{sum.excludedOptedOut + sum.excludedSuppressed}</strong>
        </div>
        <div className="summary-tile">
          <span>Excluded Invalid / Dup / Missing</span>
          <strong>
            {sum.excludedInvalid + sum.excludedDuplicate + sum.excludedNotFound + sum.excludedUnresolvedVariables}
          </strong>
        </div>
        <div className="summary-tile">
          <span>Estimated Cost</span>
          <strong>
            {costEstimate.available && costEstimate.totalCost !== null
              ? `${costEstimate.totalCost} ${costEstimate.currency}`
              : 'Unavailable'}
          </strong>
          <small>{costEstimate.note}</small>
        </div>
      </div>

      <div className="editor-section">
        <div className="btn-row">
          <label className="checkbox-row">
            <input
              type="radio"
              name="prepMode"
              checked={mode === 'DRAFT'}
              onChange={() => onModeChange('DRAFT')}
            />
            <span>Save as Draft</span>
          </label>
          <label className="checkbox-row">
            <input
              type="radio"
              name="prepMode"
              checked={mode === 'READY'}
              onChange={() => onModeChange('READY')}
            />
            <span>Prepare Ready (Start Later in 5B)</span>
          </label>
          <label className="checkbox-row">
            <input
              type="radio"
              name="prepMode"
              checked={mode === 'SCHEDULED'}
              onChange={() => onModeChange('SCHEDULED')}
            />
            <span>Schedule (IST)</span>
          </label>
        </div>

        {mode === 'SCHEDULED' && (
          <label className="field">
            <span>Schedule Date &amp; Time (IST, Asia/Kolkata)</span>
            <input
              type="datetime-local"
              value={scheduledAtIst}
              onChange={(e) => onScheduleChange(e.target.value)}
            />
            {preview.scheduledAtUtc && (
              <span className="subtitle">
                Scheduled time: {formatIstDateTime(preview.scheduledAtUtc)}
              </span>
            )}
          </label>
        )}
      </div>

      {preview.previews.length > 0 && (
        <div className="editor-section">
          <strong>Personalized Message Previews ({preview.previews.length} sample)</strong>
          <div className="template-choice-list">
            {preview.previews.map((item, idx) => (
              <div key={idx} className="wa-bubble">
                <div className="subtitle">
                  To: <strong>{item.recipientName}</strong> ({item.recipientPhone})
                </div>
                {item.renderedHeader && <div className="wa-header">{item.renderedHeader}</div>}
                <div className="wa-body">{item.renderedBody}</div>
                {item.renderedFooter && <div className="wa-footer">{item.renderedFooter}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {preview.excludedSamples.length > 0 && (
        <div className="issues-section">
          <strong>Excluded Recipients ({preview.excludedSamples.length} shown)</strong>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Input / Name</th>
                  <th>Phone</th>
                  <th>Reason</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {preview.excludedSamples.slice(0, 25).map((ex, idx) => (
                  <tr key={idx}>
                    <td>{ex.rawInput}</td>
                    <td>{ex.phone ?? '—'}</td>
                    <td><span className="badge badge-warn">{ex.reason}</span></td>
                    <td>{ex.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
