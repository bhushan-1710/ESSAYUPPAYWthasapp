import type {
  CampaignVariableMappingItem,
  VariableSourceField,
} from '@eassyupaay/shared';

export interface RequiredTemplateVar {
  component: 'HEADER' | 'BODY' | 'BUTTON_URL';
  index: number;
}

interface CampaignVariableMapperProps {
  requiredVariables: RequiredTemplateVar[];
  mapping: CampaignVariableMappingItem[];
  onChange: (next: CampaignVariableMappingItem[]) => void;
}

export function CampaignVariableMapper({
  requiredVariables,
  mapping,
  onChange,
}: CampaignVariableMapperProps) {
  if (requiredVariables.length === 0) {
    return (
      <div className="info-banner">
        This template has no dynamic variables. Click Next to preview and review the campaign.
      </div>
    );
  }

  const getRule = (component: RequiredTemplateVar['component'], index: number) =>
    mapping.find((m) => m.component === component && m.index === index) ?? {
      component,
      index,
      sourceField: 'name' as VariableSourceField,
      fallback: '',
    };

  const updateRule = (updated: CampaignVariableMappingItem) => {
    const others = mapping.filter(
      (m) => !(m.component === updated.component && m.index === updated.index),
    );
    onChange([...others, updated]);
  };

  return (
    <div className="form-stack">
      <p className="subtitle">
        Map each template placeholder to a contact field and optional fallback text.
      </p>
      {requiredVariables.map((spec) => {
        const rule = getRule(spec.component, spec.index);
        return (
          <div key={`${spec.component}:${spec.index}`} className="mapping-grid editor-section">
            <div className="field">
              <span>Placeholder</span>
              <strong>
                {spec.component} {`{{${spec.index}}}`}
              </strong>
            </div>
            <label className="field">
              <span>Source Field</span>
              <select
                value={rule.sourceField}
                onChange={(e) =>
                  updateRule({ ...rule, sourceField: e.target.value as VariableSourceField })
                }
              >
                <option value="name">Contact Name</option>
                <option value="phone">Contact Phone</option>
                <option value="static">Fixed Fallback Value</option>
              </select>
            </label>
            <label className="field">
              <span>Fallback Value</span>
              <input
                type="text"
                value={rule.fallback}
                onChange={(e) => updateRule({ ...rule, fallback: e.target.value })}
                placeholder="e.g. Valued Customer"
              />
            </label>
          </div>
        );
      })}
    </div>
  );
}
