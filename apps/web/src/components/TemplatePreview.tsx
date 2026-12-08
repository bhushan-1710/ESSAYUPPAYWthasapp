import {
  renderTemplatePreviewText,
  type TemplateButton,
} from '@eassyupaay/shared';

export interface TemplatePreviewProps {
  headerFormat: 'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT';
  headerText: string;
  headerSample: string;
  headerMediaHandle: string;
  bodyText: string;
  bodySamples: string[];
  footerText: string;
  buttons: TemplateButton[];
}

export function TemplatePreview({
  headerFormat,
  headerText,
  headerSample,
  headerMediaHandle,
  bodyText,
  bodySamples,
  footerText,
  buttons,
}: TemplatePreviewProps) {
  const renderedHeader = renderTemplatePreviewText(headerText, [headerSample]);
  const renderedBody = renderTemplatePreviewText(
    bodyText || 'Your message body preview appears here…',
    bodySamples,
  );

  return (
    <aside className="wa-preview-shell" aria-label="WhatsApp Template Preview">
      <div className="wa-preview-label">Live WhatsApp Preview</div>
      <div className="wa-bubble">
        {headerFormat === 'TEXT' && headerText.trim() && (
          <div className="wa-header">{renderedHeader}</div>
        )}
        {headerFormat !== 'NONE' && headerFormat !== 'TEXT' && (
          <div className="wa-media-placeholder">
            [{headerFormat} Header{headerMediaHandle.trim() ? `: ${headerMediaHandle}` : ''}]
          </div>
        )}
        <div className="wa-body">{renderedBody}</div>
        {footerText.trim() && <div className="wa-footer">{footerText}</div>}
        {buttons.length > 0 && (
          <div className="wa-buttons">
            {buttons.map((btn, idx) => (
              <div key={idx} className="wa-button-chip">
                {btn.type === 'URL' ? '🔗 ' : btn.type === 'PHONE_NUMBER' ? '📞 ' : '↩ '}
                {btn.text || `Button ${idx + 1}`}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
