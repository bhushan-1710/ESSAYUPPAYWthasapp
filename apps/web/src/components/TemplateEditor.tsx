import { useMemo, useState, type FormEvent } from 'react';
import {
  analyzePlaceholders,
  TEMPLATE_NAME_REGEX,
  validateTemplateComponents,
  type TemplateButton,
  type TemplateCategory,
  type TemplateComponent,
  type WhatsAppTemplate,
} from '@eassyupaay/shared';
import { createTemplateApi, updateTemplateApi } from '../services/templatesApi';
import { TemplatePreview } from './TemplatePreview';

interface TemplateEditorProps {
  wabaId: string;
  template: WhatsAppTemplate | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

type HeaderFormat = 'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT';

function extractInitialState(template: WhatsAppTemplate | null) {
  let headerFormat: HeaderFormat = 'NONE';
  let headerText = '';
  let headerSample = '';
  let headerMediaHandle = '';
  let bodyText = '';
  let bodySamples: string[] = [];
  let footerText = '';
  let buttons: TemplateButton[] = [];

  if (template) {
    for (const comp of template.components) {
      if (comp.type === 'HEADER') {
        const h = comp as {
          format?: HeaderFormat;
          text?: string;
          example?: { header_text?: string[]; header_handle?: string[] };
        };
        headerFormat = h.format ?? 'NONE';
        headerText = h.text ?? '';
        headerSample = h.example?.header_text?.[0] ?? '';
        headerMediaHandle = h.example?.header_handle?.[0] ?? '';
      } else if (comp.type === 'BODY') {
        const b = comp as { text?: string; example?: { body_text?: string[][] } };
        bodyText = b.text ?? '';
        bodySamples = b.example?.body_text?.[0] ? [...b.example.body_text[0]] : [];
      } else if (comp.type === 'FOOTER') {
        const f = comp as { text?: string };
        footerText = f.text ?? '';
      } else if (comp.type === 'BUTTONS') {
        const bg = comp as { buttons?: TemplateButton[] };
        buttons = Array.isArray(bg.buttons) ? [...bg.buttons] : [];
      }
    }
  }

  return {
    headerFormat,
    headerText,
    headerSample,
    headerMediaHandle,
    bodyText,
    bodySamples,
    footerText,
    buttons,
  };
}

export function TemplateEditor({ wabaId, template, onClose, onSaved }: TemplateEditorProps) {
  const isEdit = template !== null;
  const initial = extractInitialState(template);

  const [name, setName] = useState(template?.name ?? '');
  const [language, setLanguage] = useState(template?.language ?? 'en_US');
  const [category, setCategory] = useState<TemplateCategory>(template?.category ?? 'MARKETING');

  const [headerFormat, setHeaderFormat] = useState<HeaderFormat>(initial.headerFormat);
  const [headerText, setHeaderText] = useState(initial.headerText);
  const [headerSample, setHeaderSample] = useState(initial.headerSample);
  const [headerMediaHandle, setHeaderMediaHandle] = useState(initial.headerMediaHandle);

  const [bodyText, setBodyText] = useState(initial.bodyText);
  const [bodySamples, setBodySamples] = useState<string[]>(initial.bodySamples);
  const [footerText, setFooterText] = useState(initial.footerText);
  const [buttons, setButtons] = useState<TemplateButton[]>(initial.buttons);

  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const bodyAnalysis = useMemo(() => analyzePlaceholders(bodyText), [bodyText]);
  const headerAnalysis = useMemo(
    () => (headerFormat === 'TEXT' ? analyzePlaceholders(headerText) : analyzePlaceholders('')),
    [headerFormat, headerText],
  );

  const normalizedBodySamples = useMemo(() => {
    return Array.from({ length: bodyAnalysis.count }, (_, idx) => bodySamples[idx] ?? '');
  }, [bodyAnalysis.count, bodySamples]);

  const builtComponents = useMemo((): TemplateComponent[] => {
    const components: TemplateComponent[] = [];
    if (headerFormat === 'TEXT') {
      components.push({
        type: 'HEADER',
        format: 'TEXT',
        text: headerText,
        ...(headerAnalysis.count === 1 ? { example: { header_text: [headerSample] } } : {}),
      });
    } else if (headerFormat !== 'NONE') {
      components.push({
        type: 'HEADER',
        format: headerFormat,
        example: { header_handle: [headerMediaHandle] },
      });
    }

    components.push({
      type: 'BODY',
      text: bodyText,
      ...(bodyAnalysis.count > 0 ? { example: { body_text: [normalizedBodySamples] } } : {}),
    });

    if (footerText.trim()) {
      components.push({ type: 'FOOTER', text: footerText.trim() });
    }

    if (buttons.length > 0) {
      components.push({ type: 'BUTTONS', buttons });
    }

    return components;
  }, [
    headerFormat,
    headerText,
    headerAnalysis.count,
    headerSample,
    headerMediaHandle,
    bodyText,
    bodyAnalysis.count,
    normalizedBodySamples,
    footerText,
    buttons,
  ]);

  const validationErrors = useMemo(() => {
    const errs: string[] = [];
    if (!isEdit && !TEMPLATE_NAME_REGEX.test(name.trim())) {
      errs.push('Template name must use lowercase letters, numbers, and underscores only (a-z, 0-9, _).');
    }
    if (!isEdit && !/^[a-z]{2}(_[A-Z]{2})?$/.test(language.trim())) {
      errs.push('Language must be a valid locale like en, en_US, hi, or mr.');
    }
    for (const issue of validateTemplateComponents(builtComponents)) {
      errs.push(issue.message);
    }
    return errs;
  }, [isEdit, name, language, builtComponents]);

  const addButton = (type: TemplateButton['type']) => {
    if (buttons.length >= 10) return;
    if (type === 'QUICK_REPLY') {
      setButtons([...buttons, { type: 'QUICK_REPLY', text: '' }]);
    } else if (type === 'URL') {
      setButtons([...buttons, { type: 'URL', text: '', url: 'https://' }]);
    } else {
      setButtons([...buttons, { type: 'PHONE_NUMBER', text: '', phone_number: '+91' }]);
    }
  };

  const updateButton = (idx: number, next: TemplateButton) => {
    setButtons(buttons.map((b, i) => (i === idx ? next : b)));
  };

  const removeButton = (idx: number) => {
    setButtons(buttons.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (validationErrors.length > 0) return;

    setSubmitting(true);
    setServerError(null);
    try {
      if (isEdit) {
        await updateTemplateApi(template.wabaId, template.name, template.language, {
          category,
          components: builtComponents,
        });
        onSaved(`Template "${template.name}" submitted for update. Final approval comes from YCloud/Meta.`);
      } else {
        await createTemplateApi({
          wabaId,
          name: name.trim(),
          language: language.trim(),
          category,
          components: builtComponents,
        });
        onSaved(`Template "${name.trim()}" submitted to YCloud (status: PENDING until Meta review).`);
      }
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Unable to submit template');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={isEdit ? 'Edit Template' : 'Create Template'}>
      <div className="modal-panel modal-xl">
        <div className="modal-header">
          <div>
            <h3>{isEdit ? `Edit Template: ${template.name} (${template.language})` : 'Create WhatsApp Template'}</h3>
            <p className="subtitle">WABA: {isEdit ? template.wabaId : wabaId}</p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} disabled={submitting}>
            Close
          </button>
        </div>

        {serverError && (
          <div role="alert" className="alert alert-error">
            {serverError}
          </div>
        )}

        <div className="editor-layout">
          <form onSubmit={(e) => void handleSubmit(e)} className="form-stack">
            <fieldset className="editor-section">
              <legend>1. Basic Information</legend>
              <div className="mapping-grid">
                <label className="field">
                  <span>Template Name</span>
                  <input
                    type="text"
                    required
                    disabled={isEdit}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="diwali_offer_2026"
                  />
                </label>
                <label className="field">
                  <span>Language</span>
                  <select
                    disabled={isEdit}
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                  >
                    <option value="en_US">en_US (English US)</option>
                    <option value="en">en (English)</option>
                    <option value="hi">hi (Hindi)</option>
                    <option value="mr">mr (Marathi)</option>
                  </select>
                </label>
                <label className="field">
                  <span>Category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TemplateCategory)}
                  >
                    <option value="MARKETING">MARKETING (Offers, promos, announcements)</option>
                    <option value="UTILITY">UTILITY (Order/account updates only)</option>
                    <option value="AUTHENTICATION">AUTHENTICATION (OTP / verification)</option>
                  </select>
                </label>
              </div>
              <p className="subtitle">
                Promotional content must use MARKETING. Submitting promotions as UTILITY causes Meta rejection.
              </p>
            </fieldset>

            <fieldset className="editor-section">
              <legend>2. Header (Optional)</legend>
              <label className="field">
                <span>Header Type</span>
                <select
                  value={headerFormat}
                  onChange={(e) => setHeaderFormat(e.target.value as HeaderFormat)}
                >
                  <option value="NONE">None</option>
                  <option value="TEXT">Text (max 60 chars, max 1 variable)</option>
                  <option value="IMAGE">Image (sample handle/URL)</option>
                  <option value="VIDEO">Video (sample handle/URL)</option>
                  <option value="DOCUMENT">Document (sample handle/URL)</option>
                </select>
              </label>

              {headerFormat === 'TEXT' && (
                <div className="mapping-grid">
                  <label className="field">
                    <span>Header Text</span>
                    <input
                      type="text"
                      maxLength={60}
                      value={headerText}
                      onChange={(e) => setHeaderText(e.target.value)}
                      placeholder="Special Update for {{1}}"
                    />
                  </label>
                  {headerAnalysis.count === 1 && (
                    <label className="field">
                      <span>Header Variable {"{{1}}"} Sample</span>
                      <input
                        type="text"
                        value={headerSample}
                        onChange={(e) => setHeaderSample(e.target.value)}
                        placeholder="Valued Customer"
                      />
                    </label>
                  )}
                </div>
              )}

              {headerFormat !== 'NONE' && headerFormat !== 'TEXT' && (
                <label className="field">
                  <span>Sample Media Handle / URL (required by Meta)</span>
                  <input
                    type="text"
                    value={headerMediaHandle}
                    onChange={(e) => setHeaderMediaHandle(e.target.value)}
                    placeholder="https://example.com/sample.jpg"
                  />
                </label>
              )}
            </fieldset>

            <fieldset className="editor-section">
              <legend>3. Body &amp; Variables (Required)</legend>
              <label className="field">
                <span>Body Text ({bodyText.length}/1024 chars, detected variables: {bodyAnalysis.count})</span>
                <textarea
                  rows={4}
                  maxLength={1024}
                  required
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  placeholder="नमस्ते {{1}}, आपका ऑर्डर {{2}} तैयार है।"
                />
              </label>

              {bodyAnalysis.count > 0 && (
                <div className="mapping-grid">
                  {bodyAnalysis.variables.map((varNum, idx) => (
                    <label key={varNum} className="field">
                      <span>Sample for {`{{${varNum}}}`}</span>
                      <input
                        type="text"
                        required
                        value={normalizedBodySamples[idx] ?? ''}
                        onChange={(e) => {
                          const next = [...normalizedBodySamples];
                          next[idx] = e.target.value;
                          setBodySamples(next);
                        }}
                        placeholder={`Sample ${varNum}`}
                      />
                    </label>
                  ))}
                </div>
              )}
            </fieldset>

            <fieldset className="editor-section">
              <legend>4. Footer (Optional)</legend>
              <label className="field">
                <span>Footer Text ({footerText.length}/60 chars)</span>
                <input
                  type="text"
                  maxLength={60}
                  value={footerText}
                  onChange={(e) => setFooterText(e.target.value)}
                  placeholder="Reply STOP to opt out"
                />
              </label>
            </fieldset>

            <fieldset className="editor-section">
              <legend>5. Buttons (Optional)</legend>
              <div className="btn-row">
                <button type="button" className="btn btn-sm" onClick={() => addButton('QUICK_REPLY')}>
                  + Quick Reply
                </button>
                <button type="button" className="btn btn-sm" onClick={() => addButton('URL')}>
                  + URL Button
                </button>
                <button type="button" className="btn btn-sm" onClick={() => addButton('PHONE_NUMBER')}>
                  + Phone Button
                </button>
              </div>
              {buttons.map((btn, idx) => (
                <div key={idx} className="button-editor-row">
                  <span className="tag-pill">{btn.type}</span>
                  <input
                    type="text"
                    maxLength={25}
                    placeholder="Button label (max 25)"
                    value={btn.text}
                    onChange={(e) => updateButton(idx, { ...btn, text: e.target.value })}
                  />
                  {btn.type === 'URL' && (
                    <input
                      type="url"
                      placeholder="https://example.com"
                      value={btn.url}
                      onChange={(e) => updateButton(idx, { ...btn, url: e.target.value })}
                    />
                  )}
                  {btn.type === 'PHONE_NUMBER' && (
                    <input
                      type="text"
                      placeholder="+919876543210"
                      value={btn.phone_number}
                      onChange={(e) => updateButton(idx, { ...btn, phone_number: e.target.value })}
                    />
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => removeButton(idx)}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </fieldset>

            {validationErrors.length > 0 && (
              <div role="alert" className="alert alert-warn">
                <strong>Validation Issues:</strong>
                <ul className="compact-list">
                  {validationErrors.map((msg, i) => (
                    <li key={i}>{msg}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="modal-actions">
              <button type="button" className="btn" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting || validationErrors.length > 0}
              >
                {submitting ? 'Submitting…' : isEdit ? 'Save & Resubmit' : 'Submit Template'}
              </button>
            </div>
          </form>

          <TemplatePreview
            headerFormat={headerFormat}
            headerText={headerText}
            headerSample={headerSample}
            headerMediaHandle={headerMediaHandle}
            bodyText={bodyText}
            bodySamples={normalizedBodySamples}
            footerText={footerText}
            buttons={buttons}
          />
        </div>
      </div>
    </div>
  );
}
