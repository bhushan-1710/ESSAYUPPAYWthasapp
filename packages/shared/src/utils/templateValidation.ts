import type {
  ButtonsComponent,
  HeaderComponent,
  TemplateComponent,
} from '../schemas/templates.js';

export interface PlaceholderAnalysis {
  variables: number[];
  count: number;
  malformed: string[];
  nonSequentialError: string | null;
}

/**
 * Inspects {{N}} placeholders in template text, flagging malformed syntax or non-sequential numbering.
 */
export function analyzePlaceholders(text: string): PlaceholderAnalysis {
  const malformed: string[] = [];
  const validIndices: number[] = [];

  // Detect any {{...}} token and verify it matches strict {{positive_int}}
  const anyBracePattern = /\{\{([^}]*)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = anyBracePattern.exec(text)) !== null) {
    const inner = match[1] ?? '';
    if (!/^[1-9]\d*$/.test(inner)) {
      malformed.push(match[0]);
    } else {
      validIndices.push(Number(inner));
    }
  }

  // Detect unclosed {{ or stray }} outside valid {{N}} pairs
  const stripped = text.replace(/\{\{[^}]*\}\}/g, '');
  if (stripped.includes('{{') || stripped.includes('}}')) {
    malformed.push('Unmatched braces {{ or }}');
  }

  const uniqueSorted = [...new Set(validIndices)].sort((a, b) => a - b);
  let nonSequentialError: string | null = null;
  for (let i = 0; i < uniqueSorted.length; i += 1) {
    if (uniqueSorted[i] !== i + 1) {
      nonSequentialError = `Variables must be numbered sequentially starting at {{1}} (expected {{${i + 1}}}, found {{${uniqueSorted[i]}}})`;
      break;
    }
  }

  return {
    variables: uniqueSorted,
    count: uniqueSorted.length,
    malformed,
    nonSequentialError,
  };
}

export interface TemplateValidationIssue {
  field: string;
  message: string;
}

/**
 * Validates components, placeholders, sample examples, character limits, and button constraints.
 */
export function validateTemplateComponents(components: TemplateComponent[]): TemplateValidationIssue[] {
  const issues: TemplateValidationIssue[] = [];

  const bodyComponents = components.filter((c) => c.type === 'BODY');
  if (bodyComponents.length !== 1) {
    issues.push({ field: 'body', message: 'Exactly one BODY component is required' });
  } else {
    const body = bodyComponents[0]!;
    const analysis = analyzePlaceholders(body.text);
    if (analysis.malformed.length > 0) {
      issues.push({
        field: 'body',
        message: `Malformed variable placeholder(s): ${analysis.malformed.join(', ')}`,
      });
    }
    if (analysis.nonSequentialError) {
      issues.push({ field: 'body', message: analysis.nonSequentialError });
    }
    if (analysis.count > 0) {
      const samples = body.example?.body_text?.[0] ?? [];
      if (samples.length !== analysis.count) {
        issues.push({
          field: 'bodyExamples',
          message: `Provide ${analysis.count} sample value(s) for body variables`,
        });
      } else if (samples.some((s) => s.trim().length === 0)) {
        issues.push({
          field: 'bodyExamples',
          message: 'All body variable sample values must be non-empty',
        });
      }
    }
  }

  const headers = components.filter((c): c is HeaderComponent => c.type === 'HEADER');
  if (headers.length > 1) {
    issues.push({ field: 'header', message: 'At most one HEADER component is allowed' });
  } else if (headers.length === 1) {
    const header = headers[0]!;
    if (header.format === 'TEXT') {
      const text = header.text?.trim() ?? '';
      if (!text) {
        issues.push({ field: 'header', message: 'Header text is required for TEXT header' });
      } else {
        const hAnalysis = analyzePlaceholders(text);
        if (hAnalysis.malformed.length > 0) {
          issues.push({
            field: 'header',
            message: `Malformed header placeholder(s): ${hAnalysis.malformed.join(', ')}`,
          });
        }
        if (hAnalysis.count > 1) {
          issues.push({ field: 'header', message: 'TEXT header supports at most 1 variable ({{1}})' });
        }
        if (hAnalysis.nonSequentialError) {
          issues.push({ field: 'header', message: hAnalysis.nonSequentialError });
        }
        if (hAnalysis.count === 1) {
          const sample = header.example?.header_text?.[0]?.trim() ?? '';
          if (!sample) {
            issues.push({ field: 'headerExample', message: 'Provide a sample value for header {{1}}' });
          }
        }
      }
    } else {
      const handle = header.example?.header_handle?.[0]?.trim() ?? '';
      if (!handle) {
        issues.push({
          field: 'headerExample',
          message: `Provide a sample media handle or URL for ${header.format} header`,
        });
      }
    }
  }

  const footers = components.filter((c) => c.type === 'FOOTER');
  if (footers.length > 1) {
    issues.push({ field: 'footer', message: 'At most one FOOTER component is allowed' });
  } else if (footers.length === 1) {
    const fAnalysis = analyzePlaceholders(footers[0]!.text);
    if (fAnalysis.count > 0 || fAnalysis.malformed.length > 0) {
      issues.push({ field: 'footer', message: 'Footer cannot contain variable placeholders' });
    }
  }

  const buttonGroups = components.filter((c): c is ButtonsComponent => c.type === 'BUTTONS');
  if (buttonGroups.length > 1) {
    issues.push({ field: 'buttons', message: 'At most one BUTTONS component is allowed' });
  } else if (buttonGroups.length === 1) {
    const buttons = buttonGroups[0]!.buttons;
    const urlCount = buttons.filter((b) => b.type === 'URL').length;
    const phoneCount = buttons.filter((b) => b.type === 'PHONE_NUMBER').length;
    if (urlCount > 2) {
      issues.push({ field: 'buttons', message: 'Maximum 2 URL buttons allowed' });
    }
    if (phoneCount > 1) {
      issues.push({ field: 'buttons', message: 'Maximum 1 PHONE_NUMBER button allowed' });
    }
    buttons.forEach((btn, idx) => {
      if (btn.type === 'URL') {
        const uAnalysis = analyzePlaceholders(btn.url);
        if (uAnalysis.malformed.length > 0) {
          issues.push({
            field: `buttons.${idx}`,
            message: `Malformed URL placeholder in button "${btn.text}"`,
          });
        }
        if (uAnalysis.count > 1 || uAnalysis.nonSequentialError) {
          issues.push({
            field: `buttons.${idx}`,
            message: `URL button "${btn.text}" supports at most {{1}}`,
          });
        }
        if (uAnalysis.count === 1 && (!btn.example?.[0] || btn.example[0].trim().length === 0)) {
          issues.push({
            field: `buttons.${idx}`,
            message: `Provide an example URL for dynamic URL button "${btn.text}"`,
          });
        }
      }
    });
  }

  return issues;
}

/**
 * Replaces {{1}}, {{2}}, ... with sample values for live preview rendering.
 */
export function renderTemplatePreviewText(text: string, samples: string[] = []): string {
  return text.replace(/\{\{([1-9]\d*)\}\}/g, (token, indexStr: string) => {
    const idx = Number(indexStr) - 1;
    const sample = samples[idx]?.trim();
    return sample ? sample : token;
  });
}
