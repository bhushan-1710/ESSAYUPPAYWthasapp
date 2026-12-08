import type { AudienceFilter, AudienceType } from '@eassyupaay/shared';

interface CampaignAudienceSelectorProps {
  audienceType: AudienceType;
  audienceFilter: AudienceFilter;
  availableTags: string[];
  onChange: (type: AudienceType, filter: AudienceFilter) => void;
}

export function CampaignAudienceSelector({
  audienceType,
  audienceFilter,
  availableTags,
  onChange,
}: CampaignAudienceSelectorProps) {
  const selectedTags = audienceFilter.tags ?? [];

  const toggleTag = (tag: string) => {
    const exists = selectedTags.includes(tag);
    const nextTags = exists ? selectedTags.filter((t) => t !== tag) : [...selectedTags, tag];
    onChange('TAGS', { ...audienceFilter, tags: nextTags });
  };

  return (
    <div className="form-stack">
      <div className="btn-row">
        <button
          type="button"
          className={`btn btn-sm ${audienceType === 'ALL' ? 'btn-primary' : ''}`}
          onClick={() => onChange('ALL', {})}
        >
          All Contacts
        </button>
        <button
          type="button"
          className={`btn btn-sm ${audienceType === 'TAGS' ? 'btn-primary' : ''}`}
          onClick={() => onChange('TAGS', { tags: selectedTags })}
        >
          By Tags
        </button>
        <button
          type="button"
          className={`btn btn-sm ${audienceType === 'PASTED' ? 'btn-primary' : ''}`}
          onClick={() => onChange('PASTED', { pastedRaw: audienceFilter.pastedRaw ?? '' })}
        >
          Pasted Phone Numbers
        </button>
      </div>

      {audienceType === 'ALL' && (
        <div className="info-banner">
          Targets all eligible contacts in your local database. Opted-out and suppressed numbers are
          automatically excluded.
        </div>
      )}

      {audienceType === 'TAGS' && (
        <div className="form-stack">
          <p className="subtitle">Select one or more exact tags (matches contacts having any selected tag):</p>
          {availableTags.length === 0 ? (
            <div className="alert alert-warn">No contact tags exist yet.</div>
          ) : (
            <div className="tag-list">
              {availableTags.map((tag) => (
                <label key={tag} className="checkbox-row tag-pill">
                  <input
                    type="checkbox"
                    checked={selectedTags.includes(tag)}
                    onChange={() => toggleTag(tag)}
                  />
                  <span>{tag}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      {audienceType === 'PASTED' && (
        <label className="field">
          <span>Paste phone numbers (one per line or comma-separated)</span>
          <textarea
            rows={5}
            value={audienceFilter.pastedRaw ?? ''}
            onChange={(e) => onChange('PASTED', { pastedRaw: e.target.value })}
            placeholder={'9876543210\n+919811112222'}
          />
          <span className="subtitle">
            Matched against existing local contacts only; new numbers are never silently imported.
          </span>
        </label>
      )}
    </div>
  );
}
