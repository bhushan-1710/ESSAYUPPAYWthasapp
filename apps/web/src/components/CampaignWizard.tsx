import { useEffect, useMemo, useState } from 'react';
import {
  analyzePlaceholders,
  type AudienceFilter,
  type AudienceType,
  type CampaignPreparationMode,
  type CampaignPreviewResponse,
  type CampaignVariableMappingItem,
  type WhatsAppTemplate,
} from '@eassyupaay/shared';
import { createCampaignApi, previewCampaignApi } from '../services/campaignsApi';
import { fetchContactTags } from '../services/contactsApi';
import { fetchSettings } from '../services/settingsApi';
import { fetchTemplates } from '../services/templatesApi';
import { CampaignAudienceSelector } from './CampaignAudienceSelector';
import { CampaignReview } from './CampaignReview';
import { CampaignTemplateSelector, templateKey } from './CampaignTemplateSelector';
import { CampaignVariableMapper, type RequiredTemplateVar } from './CampaignVariableMapper';

interface CampaignWizardProps {
  onClose: () => void;
  onCreated: (message: string) => void;
}

function getRequiredVarsForTemplate(tpl: WhatsAppTemplate | null): RequiredTemplateVar[] {
  if (!tpl) return [];
  const specs: RequiredTemplateVar[] = [];
  for (const comp of tpl.components) {
    if (comp.type === 'HEADER' && 'format' in comp && comp.format === 'TEXT' && 'text' in comp && typeof comp.text === 'string') {
      for (const n of analyzePlaceholders(comp.text).variables) {
        specs.push({ component: 'HEADER', index: n });
      }
    } else if (comp.type === 'BODY' && 'text' in comp && typeof comp.text === 'string') {
      for (const n of analyzePlaceholders(comp.text).variables) {
        specs.push({ component: 'BODY', index: n });
      }
    } else if (comp.type === 'BUTTONS' && 'buttons' in comp && Array.isArray(comp.buttons)) {
      for (const btn of comp.buttons) {
        if (btn && typeof btn === 'object' && btn.type === 'URL' && typeof btn.url === 'string') {
          for (const n of analyzePlaceholders(btn.url).variables) {
            specs.push({ component: 'BUTTON_URL', index: n });
          }
        }
      }
    }
  }
  return specs;
}

export function CampaignWizard({ onClose, onCreated }: CampaignWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [availableTags, setAvailableTags] = useState<string[]>([]);

  const [name, setName] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState<WhatsAppTemplate | null>(null);
  const [audienceType, setAudienceType] = useState<AudienceType>('ALL');
  const [audienceFilter, setAudienceFilter] = useState<AudienceFilter>({});
  const [variableMapping, setVariableMapping] = useState<CampaignVariableMappingItem[]>([]);
  const [mode, setMode] = useState<CampaignPreparationMode>('READY');
  const [scheduledAtIst, setScheduledAtIst] = useState('');
  const [preview, setPreview] = useState<CampaignPreviewResponse | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const settings = await fetchSettings();
        const [tplRes, tags] = await Promise.all([
          fetchTemplates({ wabaId: settings.selectedWabaId ?? undefined }),
          fetchContactTags(),
        ]);
        if (!active) return;
        setTemplates(tplRes.items);
        setAvailableTags(tags);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load wizard data');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const requiredVars = useMemo(() => getRequiredVarsForTemplate(selectedTemplate), [selectedTemplate]);

  const handleSelectTemplate = (tpl: WhatsAppTemplate) => {
    setSelectedTemplate(tpl);
    const vars = getRequiredVarsForTemplate(tpl);
    setVariableMapping(
      vars.map((v) => ({
        component: v.component,
        index: v.index,
        sourceField: 'name',
        fallback: '',
      })),
    );
  };

  const runPreviewAndGoToReview = async (
    nextMode: CampaignPreparationMode = mode,
    nextSchedule: string = scheduledAtIst,
  ) => {
    if (!selectedTemplate) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await previewCampaignApi({
        templateWabaId: selectedTemplate.wabaId,
        templateName: selectedTemplate.name,
        templateLanguage: selectedTemplate.language,
        audienceType,
        audienceFilter,
        variableMapping,
        mode: nextMode,
        scheduledAtIst: nextMode === 'SCHEDULED' ? nextSchedule : undefined,
      });
      setPreview(res);
      setStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate campaign preview');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async () => {
    if (!selectedTemplate) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await createCampaignApi({
        name: name.trim(),
        templateWabaId: selectedTemplate.wabaId,
        templateName: selectedTemplate.name,
        templateLanguage: selectedTemplate.language,
        audienceType,
        audienceFilter,
        variableMapping,
        mode,
        scheduledAtIst: mode === 'SCHEDULED' ? scheduledAtIst : undefined,
      });
      onCreated(
        `Campaign "${created.name}" prepared (${created.status}) with ${created.estimatedRecipientCount} frozen recipient(s).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to prepare campaign');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create Campaign Wizard">
      <div className="modal-panel modal-xl">
        <div className="modal-header">
          <div>
            <h3>Create Campaign — Step {step} of 4</h3>
            <p className="subtitle">
              {step === 1 && 'Name campaign and select an APPROVED template'}
              {step === 2 && 'Choose target audience'}
              {step === 3 && 'Map template variables'}
              {step === 4 && 'Review validation, cost estimate, and freeze recipients'}
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} disabled={submitting}>
            Close
          </button>
        </div>

        {error && (
          <div role="alert" className="alert alert-error">
            {error}
          </div>
        )}

        {loading ? (
          <p className="empty-state">Loading templates and contact tags…</p>
        ) : (
          <div className="form-stack">
            {step === 1 && (
              <>
                <label className="field">
                  <span>Campaign Name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Diwali Offer Broadcast"
                  />
                </label>
                <CampaignTemplateSelector
                  templates={templates}
                  selectedKey={selectedTemplate ? templateKey(selectedTemplate) : ''}
                  onSelect={handleSelectTemplate}
                />
                <div className="modal-actions">
                  <button type="button" className="btn" onClick={onClose}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!name.trim() || !selectedTemplate}
                    onClick={() => setStep(2)}
                  >
                    Next: Audience
                  </button>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <CampaignAudienceSelector
                  audienceType={audienceType}
                  audienceFilter={audienceFilter}
                  availableTags={availableTags}
                  onChange={(type, filter) => {
                    setAudienceType(type);
                    setAudienceFilter(filter);
                  }}
                />
                <div className="modal-actions">
                  <button type="button" className="btn" onClick={() => setStep(1)}>
                    Back
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => setStep(3)}>
                    Next: Variables
                  </button>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <CampaignVariableMapper
                  requiredVariables={requiredVars}
                  mapping={variableMapping}
                  onChange={setVariableMapping}
                />
                <div className="modal-actions">
                  <button type="button" className="btn" onClick={() => setStep(2)} disabled={submitting}>
                    Back
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={submitting}
                    onClick={() => void runPreviewAndGoToReview()}
                  >
                    {submitting ? 'Generating Preview…' : 'Next: Review'}
                  </button>
                </div>
              </>
            )}

            {step === 4 && preview && (
              <>
                <CampaignReview
                  campaignName={name}
                  mode={mode}
                  scheduledAtIst={scheduledAtIst}
                  preview={preview}
                  onModeChange={(nextMode) => {
                    setMode(nextMode);
                    if (nextMode !== 'SCHEDULED') {
                      void runPreviewAndGoToReview(nextMode, scheduledAtIst);
                    }
                  }}
                  onScheduleChange={(val) => {
                    setScheduledAtIst(val);
                    if (val) {
                      void runPreviewAndGoToReview('SCHEDULED', val);
                    }
                  }}
                />
                <div className="modal-actions">
                  <button type="button" className="btn" onClick={() => setStep(3)} disabled={submitting}>
                    Back
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={
                      submitting ||
                      (mode !== 'DRAFT' && preview.audienceSummary.eligibleCount === 0) ||
                      (mode === 'SCHEDULED' && !scheduledAtIst)
                    }
                    onClick={() => void handleConfirm()}
                  >
                    {submitting
                      ? 'Saving…'
                      : mode === 'DRAFT'
                        ? 'Save Draft'
                        : mode === 'SCHEDULED'
                          ? 'Schedule Campaign'
                          : 'Confirm & Freeze Campaign'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
