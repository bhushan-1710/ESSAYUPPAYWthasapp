import {
  isTemplateCampaignEligible,
  type WhatsAppTemplate,
} from '@eassyupaay/shared';

interface CampaignTemplateSelectorProps {
  templates: WhatsAppTemplate[];
  selectedKey: string;
  onSelect: (template: WhatsAppTemplate) => void;
}

export function templateKey(t: WhatsAppTemplate): string {
  return `${t.wabaId}::${t.name}::${t.language}`;
}

export function CampaignTemplateSelector({
  templates,
  selectedKey,
  onSelect,
}: CampaignTemplateSelectorProps) {
  const approved = templates.filter((t) => isTemplateCampaignEligible(t.status));
  const ineligible = templates.filter((t) => !isTemplateCampaignEligible(t.status));

  return (
    <div className="form-stack">
      <p className="subtitle">
        Only <strong>APPROVED</strong> templates for the selected WABA are eligible for campaigns.
      </p>

      {approved.length === 0 ? (
        <div className="alert alert-warn">
          No APPROVED templates found. Sync templates in the Templates tab or wait for Meta approval.
        </div>
      ) : (
        <div className="template-choice-list">
          {approved.map((tpl) => {
            const key = templateKey(tpl);
            const isSelected = key === selectedKey;
            const bodyComp = tpl.components.find((c) => c.type === 'BODY') as
              | { text?: string }
              | undefined;
            return (
              <label
                key={key}
                className={`choice-card ${isSelected ? 'choice-card-active' : ''}`}
              >
                <input
                  type="radio"
                  name="campaignTemplate"
                  checked={isSelected}
                  onChange={() => onSelect(tpl)}
                />
                <div className="choice-card-body">
                  <div className="btn-row">
                    <strong>{tpl.name}</strong>
                    <span className="tag-pill">{tpl.language}</span>
                    <span className="tag-pill">{tpl.category}</span>
                    <span className="badge badge-ok">{tpl.status}</span>
                  </div>
                  <div className="subtitle">{bodyComp?.text ?? ''}</div>
                </div>
              </label>
            );
          })}
        </div>
      )}

      {ineligible.length > 0 && (
        <p className="subtitle">
          {ineligible.length} template(s) hidden/ineligible because status is not APPROVED
          (PENDING, REJECTED, PAUSED, DISABLED, ARCHIVED, or IN_APPEAL).
        </p>
      )}
    </div>
  );
}
