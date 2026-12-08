import type { DatabaseSync } from 'node:sqlite';
import {
  CampaignNotEditableError,
  CampaignNotFoundError,
  createCampaignWithRecipients,
  deleteCampaign,
  findExistingAndSuppressedPhones,
  getCampaignById,
  getSettings,
  getTemplate,
  listAudienceContacts,
  listCampaignRecipients,
  listCampaigns,
  updateCampaignWithRecipients,
  type AudienceContactCandidate,
  type CampaignRecipientSnapshotInput,
} from '@eassyupaay/database';
import {
  analyzePlaceholders,
  isTemplateCampaignEligible,
  renderTemplatePreviewText,
  type Campaign,
  type CampaignCostEstimate,
  type CampaignDetailResponse,
  type CampaignListQuery,
  type CampaignListResponse,
  type CampaignMessagePreviewItem,
  type CampaignPreviewRequest,
  type CampaignPreviewResponse,
  type CampaignVariableMappingItem,
  type CreateCampaignDto,
  type ExcludedRecipientItem,
  type RenderedVariablesSnapshot,
  type TemplateCategory,
  type UpdateCampaignDto,
  type WhatsAppTemplate,
} from '@eassyupaay/shared';
import { AppError } from '../middleware/errorHandler.js';
import { normalizePhoneNumber } from '../utils/phone.js';

interface RequiredVarSpec {
  component: 'HEADER' | 'BODY' | 'BUTTON_URL';
  index: number;
}

function extractRequiredVariables(template: WhatsAppTemplate): RequiredVarSpec[] {
  const specs: RequiredVarSpec[] = [];
  for (const comp of template.components) {
    if (comp.type === 'HEADER' && 'format' in comp && comp.format === 'TEXT' && 'text' in comp && typeof comp.text === 'string') {
      const analysis = analyzePlaceholders(comp.text);
      for (const n of analysis.variables) {
        specs.push({ component: 'HEADER', index: n });
      }
    } else if (comp.type === 'BODY' && 'text' in comp && typeof comp.text === 'string') {
      const analysis = analyzePlaceholders(comp.text);
      for (const n of analysis.variables) {
        specs.push({ component: 'BODY', index: n });
      }
    } else if (comp.type === 'BUTTONS' && 'buttons' in comp && Array.isArray(comp.buttons)) {
      for (const btn of comp.buttons) {
        if (btn && typeof btn === 'object' && btn.type === 'URL' && typeof btn.url === 'string') {
          const analysis = analyzePlaceholders(btn.url);
          for (const n of analysis.variables) {
            specs.push({ component: 'BUTTON_URL', index: n });
          }
        }
      }
    }
  }
  return specs;
}

/**
 * Parses an Asia/Kolkata (IST, UTC+05:30) datetime input into a canonical UTC ISO string.
 */
export function parseIstScheduleToUtc(rawIst: string, nowMs: number = Date.now()): string {
  const trimmed = rawIst.trim();
  if (!trimmed) {
    throw new AppError(400, 'INVALID_SCHEDULE', 'Scheduled date and time (IST) is required');
  }

  // If no explicit timezone offset is provided (typical HTML datetime-local), interpret as IST (+05:30)
  const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/i.test(trimmed);
  const isoCandidate = hasOffset ? trimmed : `${trimmed.length === 16 ? `${trimmed}:00` : trimmed}+05:30`;
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, 'INVALID_SCHEDULE', 'Invalid scheduled date/time format');
  }

  if (parsed.getTime() <= nowMs) {
    throw new AppError(400, 'INVALID_SCHEDULE', 'Scheduled time (IST) must be in the future');
  }

  return parsed.toISOString();
}

function resolveRateForCategory(
  category: TemplateCategory,
  costTable: ReturnType<typeof getSettings>['costTable'],
): { rate: number | null; currency: string | null } {
  const map: Record<TemplateCategory, number | undefined> = {
    MARKETING: costTable.marketing,
    UTILITY: costTable.utility,
    AUTHENTICATION: costTable.authentication,
  };
  const rate = map[category];
  if (rate === undefined || !Number.isFinite(rate) || rate < 0 || !costTable.currency.trim()) {
    return { rate: null, currency: costTable.currency?.trim() || null };
  }
  return { rate, currency: costTable.currency.trim() };
}

function renderMessageForContact(
  template: WhatsAppTemplate,
  contact: AudienceContactCandidate,
  requiredVars: RequiredVarSpec[],
  mapping: CampaignVariableMappingItem[],
):
  | {
      ok: true;
      renderedVariables: RenderedVariablesSnapshot;
      preview: CampaignMessagePreviewItem;
      snapshotText: string;
    }
  | { ok: false; missingLabel: string } {
  const mappingMap = new Map<string, CampaignVariableMappingItem>();
  for (const m of mapping) {
    mappingMap.set(`${m.component}:${m.index}`, m);
  }

  const headerVars: string[] = [];
  const bodyVars: string[] = [];
  const buttonUrlVars: string[] = [];

  for (const spec of requiredVars) {
    const rule = mappingMap.get(`${spec.component}:${spec.index}`);
    if (!rule) {
      return { ok: false, missingLabel: `${spec.component} {{${spec.index}}} has no mapping` };
    }

    let resolved = '';
    if (rule.sourceField === 'name') {
      resolved = contact.name.trim() || rule.fallback.trim();
    } else if (rule.sourceField === 'phone') {
      resolved = contact.phone.trim() || rule.fallback.trim();
    } else {
      resolved = rule.fallback.trim();
    }

    if (!resolved) {
      return {
        ok: false,
        missingLabel: `${spec.component} {{${spec.index}}} is empty and has no fallback`,
      };
    }

    if (spec.component === 'HEADER') headerVars[spec.index - 1] = resolved;
    else if (spec.component === 'BODY') bodyVars[spec.index - 1] = resolved;
    else buttonUrlVars[spec.index - 1] = resolved;
  }

  let renderedHeader: string | null = null;
  let renderedBody = '';
  let renderedFooter: string | null = null;
  const renderedButtons: string[] = [];

  for (const comp of template.components) {
    if (comp.type === 'HEADER' && 'format' in comp) {
      if (comp.format === 'TEXT' && 'text' in comp && typeof comp.text === 'string') {
        renderedHeader = renderTemplatePreviewText(comp.text, headerVars);
      } else {
        renderedHeader = `[${comp.format}]`;
      }
    } else if (comp.type === 'BODY' && 'text' in comp && typeof comp.text === 'string') {
      renderedBody = renderTemplatePreviewText(comp.text, bodyVars);
    } else if (comp.type === 'FOOTER' && 'text' in comp && typeof comp.text === 'string') {
      renderedFooter = comp.text;
    } else if (comp.type === 'BUTTONS' && 'buttons' in comp && Array.isArray(comp.buttons)) {
      for (const btn of comp.buttons) {
        if (btn && typeof btn === 'object' && 'text' in btn) {
          if (btn.type === 'URL' && 'url' in btn && typeof btn.url === 'string') {
            renderedButtons.push(`${btn.text}: ${renderTemplatePreviewText(btn.url, buttonUrlVars)}`);
          } else {
            renderedButtons.push(String(btn.text));
          }
        }
      }
    }
  }

  const snapshotParts = [renderedHeader, renderedBody, renderedFooter, ...renderedButtons].filter(
    (part): part is string => Boolean(part && part.trim().length > 0),
  );

  const resolvedVariables: RenderedVariablesSnapshot = {
    header: headerVars,
    body: bodyVars,
    buttonUrls: buttonUrlVars,
  };

  return {
    ok: true,
    renderedVariables: resolvedVariables,
    snapshotText: snapshotParts.join('\n'),
    preview: {
      recipientName: contact.name,
      recipientPhone: contact.phone,
      renderedHeader,
      renderedBody,
      renderedFooter,
      renderedButtons,
      resolvedVariables,
    },
  };
}

export class CampaignsService {
  constructor(
    private readonly db: DatabaseSync,
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

  private prepare(req: CampaignPreviewRequest): {
    template: WhatsAppTemplate;
    senderPhone: string;
    preview: CampaignPreviewResponse;
    snapshots: CampaignRecipientSnapshotInput[];
  } {
    const settings = getSettings(this.db);
    if (!settings.selectedWabaId || !settings.selectedPhoneNumber) {
      throw new AppError(
        400,
        'SENDER_NOT_CONFIGURED',
        'Configure your WhatsApp Business Account and sender phone number in Settings first.',
      );
    }

    const template = getTemplate(
      this.db,
      req.templateWabaId,
      req.templateName,
      req.templateLanguage,
    );
    if (!template) {
      throw new AppError(404, 'TEMPLATE_NOT_FOUND', 'Selected WhatsApp template was not found');
    }
    if (template.wabaId !== settings.selectedWabaId) {
      throw new AppError(
        400,
        'WABA_MISMATCH',
        'Selected template does not belong to the configured WhatsApp Business Account.',
      );
    }
    if (!isTemplateCampaignEligible(template.status)) {
      throw new AppError(
        400,
        'TEMPLATE_NOT_APPROVED',
        `Template "${template.name}" is ${template.status ?? 'PENDING'}. Only APPROVED templates can be used in campaigns.`,
      );
    }

    const scheduledAtUtc =
      req.mode === 'SCHEDULED'
        ? parseIstScheduleToUtc(req.scheduledAtIst ?? '', this.nowFn())
        : null;

    const requiredVars = extractRequiredVariables(template);

    // Resolve audience candidates
    let totalCandidates = 0;
    let matchedContacts = 0;
    let excludedInvalid = 0;
    let excludedDuplicate = 0;
    let excludedNotFound = 0;
    let excludedOptedOut = 0;
    let excludedSuppressed = 0;
    let excludedUnresolvedVariables = 0;

    const excludedSamples: ExcludedRecipientItem[] = [];
    const pushExcluded = (item: ExcludedRecipientItem) => {
      if (excludedSamples.length < 100) {
        excludedSamples.push(item);
      }
    };

    let candidateContacts: AudienceContactCandidate[] = [];

    if (req.audienceType === 'ALL') {
      candidateContacts = listAudienceContacts(this.db);
      totalCandidates = candidateContacts.length;
      matchedContacts = candidateContacts.length;
    } else if (req.audienceType === 'TAGS') {
      const tags = (req.audienceFilter.tags ?? []).map((t) => t.trim()).filter(Boolean);
      if (tags.length === 0) {
        throw new AppError(400, 'TAGS_REQUIRED', 'Select at least one tag for tag-based audience');
      }
      candidateContacts = listAudienceContacts(this.db, { tags });
      totalCandidates = candidateContacts.length;
      matchedContacts = candidateContacts.length;
    } else {
      const rawText = req.audienceFilter.pastedRaw ?? '';
      const tokens = rawText
        .split(/[\r\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (tokens.length === 0) {
        throw new AppError(400, 'PASTED_NUMBERS_REQUIRED', 'Paste at least one phone number');
      }
      totalCandidates = tokens.length;

      const seenPhones = new Set<string>();
      const validPhones: string[] = [];

      for (const token of tokens) {
        const norm = normalizePhoneNumber(token);
        if (!norm.ok) {
          excludedInvalid += 1;
          pushExcluded({
            rawInput: token,
            phone: null,
            reason: 'invalid_phone',
            detail: norm.reason,
          });
          continue;
        }
        if (seenPhones.has(norm.e164)) {
          excludedDuplicate += 1;
          pushExcluded({
            rawInput: token,
            phone: norm.e164,
            reason: 'duplicate',
            detail: 'Duplicate phone number in pasted list',
          });
          continue;
        }
        seenPhones.add(norm.e164);
        validPhones.push(norm.e164);
      }

      const { suppressed: suppressedSet } = findExistingAndSuppressedPhones(this.db, validPhones);
      const matchedList = listAudienceContacts(this.db, { phones: validPhones });
      const matchedMap = new Map(matchedList.map((c) => [c.phone, c]));

      for (const phone of validPhones) {
        const contact = matchedMap.get(phone);
        if (!contact) {
          if (suppressedSet.has(phone)) {
            excludedSuppressed += 1;
            pushExcluded({
              rawInput: phone,
              phone,
              reason: 'suppressed',
              detail: 'Number is on suppression list',
            });
          } else {
            excludedNotFound += 1;
            pushExcluded({
              rawInput: phone,
              phone,
              reason: 'not_in_contacts',
              detail: 'Number is not in the local contacts database',
            });
          }
          continue;
        }
        matchedContacts += 1;
        candidateContacts.push(contact);
      }
    }

    const snapshots: CampaignRecipientSnapshotInput[] = [];
    const previews: CampaignMessagePreviewItem[] = [];
    const seenFinalPhones = new Set<string>();

    for (const contact of candidateContacts) {
      if (seenFinalPhones.has(contact.phone)) {
        excludedDuplicate += 1;
        continue;
      }
      seenFinalPhones.add(contact.phone);

      if (contact.suppressed) {
        excludedSuppressed += 1;
        pushExcluded({
          rawInput: contact.name,
          phone: contact.phone,
          reason: 'suppressed',
          detail: 'Excluded by independent suppression list',
        });
        continue;
      }

      if (contact.optedOut) {
        excludedOptedOut += 1;
        pushExcluded({
          rawInput: contact.name,
          phone: contact.phone,
          reason: 'opted_out',
          detail: 'Contact is opted out',
        });
        continue;
      }

      const rendered = renderMessageForContact(
        template,
        contact,
        requiredVars,
        req.variableMapping,
      );
      if (!rendered.ok) {
        excludedUnresolvedVariables += 1;
        pushExcluded({
          rawInput: contact.name,
          phone: contact.phone,
          reason: 'unresolved_variable',
          detail: rendered.missingLabel,
        });
        continue;
      }

      snapshots.push({
        contactId: contact.id,
        recipientNameSnapshot: contact.name,
        recipientPhoneSnapshot: contact.phone,
        renderedVariables: rendered.renderedVariables,
        renderedMessageSnapshot: rendered.snapshotText,
      });

      if (previews.length < 5) {
        previews.push(rendered.preview);
      }
    }

    const eligibleCount = snapshots.length;
    const { rate, currency } = resolveRateForCategory(template.category, settings.costTable);
    const costEstimate: CampaignCostEstimate =
      rate !== null && currency
        ? {
            available: true,
            ratePerMessage: rate,
            totalCost: Math.round(eligibleCount * rate * 10000) / 10000,
            currency,
            note: 'Approximate estimate from Settings rate table. Actual Meta/YCloud charges may vary.',
          }
        : {
            available: false,
            ratePerMessage: null,
            totalCost: null,
            currency,
            note: 'Pricing rate unavailable in Settings cost table.',
          };

    return {
      template,
      senderPhone: settings.selectedPhoneNumber,
      snapshots,
      preview: {
        template: {
          id: template.id ?? null,
          wabaId: template.wabaId,
          name: template.name,
          language: template.language,
          category: template.category,
          status: template.status ?? 'PENDING',
          requiredVariables: requiredVars,
        },
        sender: {
          wabaId: settings.selectedWabaId,
          phoneNumber: settings.selectedPhoneNumber,
        },
        audienceSummary: {
          totalCandidates,
          matchedContacts,
          eligibleCount,
          excludedOptedOut,
          excludedSuppressed,
          excludedInvalid,
          excludedDuplicate,
          excludedNotFound,
          excludedUnresolvedVariables,
        },
        excludedSamples,
        previews,
        costEstimate,
        scheduledAtUtc,
      },
    };
  }

  previewCampaign(req: CampaignPreviewRequest): CampaignPreviewResponse {
    return this.prepare(req).preview;
  }

  createCampaign(dto: CreateCampaignDto): Campaign {
    const { template, senderPhone, preview, snapshots } = this.prepare(dto);
    if (dto.mode !== 'DRAFT' && snapshots.length === 0) {
      throw new AppError(
        400,
        'NO_ELIGIBLE_RECIPIENTS',
        'Campaign has 0 eligible recipients after suppression and validation checks.',
      );
    }

    return createCampaignWithRecipients(
      this.db,
      {
        name: dto.name,
        templateId: template.id ?? null,
        templateName: template.name,
        templateLanguage: template.language,
        templateCategory: template.category,
        wabaId: template.wabaId,
        senderPhoneNumber: senderPhone,
        audienceType: dto.audienceType,
        audienceFilter: dto.audienceFilter,
        variableMapping: dto.variableMapping,
        status: dto.mode,
        scheduledAt: preview.scheduledAtUtc,
        estimatedRecipientCount: snapshots.length,
        estimatedCost: preview.costEstimate.totalCost,
        currency: preview.costEstimate.currency,
        costRatePerMessage: preview.costEstimate.ratePerMessage,
      },
      snapshots,
    );
  }

  updateCampaign(id: number, patch: UpdateCampaignDto): Campaign {
    const existing = getCampaignById(this.db, id);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', `Campaign ${id} not found`);
    }

    const nextMode =
      patch.mode ??
      (existing.status === 'DRAFT' || existing.status === 'READY' || existing.status === 'SCHEDULED'
        ? existing.status
        : 'DRAFT');

    const merged: CreateCampaignDto = {
      name: patch.name ?? existing.name,
      templateWabaId: patch.templateWabaId ?? existing.wabaId,
      templateName: patch.templateName ?? existing.templateName,
      templateLanguage: patch.templateLanguage ?? existing.templateLanguage,
      audienceType: patch.audienceType ?? existing.audienceType,
      audienceFilter: patch.audienceFilter ?? existing.audienceFilter,
      variableMapping: patch.variableMapping ?? existing.variableMapping,
      mode: nextMode,
      scheduledAtIst:
        patch.scheduledAtIst !== undefined
          ? (patch.scheduledAtIst ?? undefined)
          : (existing.scheduledAt ?? undefined),
    };

    const { template, senderPhone, preview, snapshots } = this.prepare(merged);
    if (merged.mode !== 'DRAFT' && snapshots.length === 0) {
      throw new AppError(
        400,
        'NO_ELIGIBLE_RECIPIENTS',
        'Campaign has 0 eligible recipients after suppression and validation checks.',
      );
    }

    try {
      return updateCampaignWithRecipients(
        this.db,
        id,
        {
          name: merged.name,
          templateId: template.id ?? null,
          templateName: template.name,
          templateLanguage: template.language,
          templateCategory: template.category,
          wabaId: template.wabaId,
          senderPhoneNumber: senderPhone,
          audienceType: merged.audienceType,
          audienceFilter: merged.audienceFilter,
          variableMapping: merged.variableMapping,
          status: merged.mode,
          scheduledAt: preview.scheduledAtUtc,
          estimatedRecipientCount: snapshots.length,
          estimatedCost: preview.costEstimate.totalCost,
          currency: preview.costEstimate.currency,
          costRatePerMessage: preview.costEstimate.ratePerMessage,
        },
        snapshots,
      );
    } catch (err) {
      if (err instanceof CampaignNotFoundError) {
        throw new AppError(404, 'NOT_FOUND', err.message);
      }
      if (err instanceof CampaignNotEditableError) {
        throw new AppError(409, 'CAMPAIGN_NOT_EDITABLE', err.message);
      }
      throw err;
    }
  }

  listCampaigns(query: Partial<CampaignListQuery>): CampaignListResponse {
    return listCampaigns(this.db, query);
  }

  getCampaignDetail(id: number, page = 1, pageSize = 50): CampaignDetailResponse {
    const campaign = getCampaignById(this.db, id);
    if (!campaign) {
      throw new AppError(404, 'NOT_FOUND', `Campaign ${id} not found`);
    }
    const recipients = listCampaignRecipients(this.db, id, page, pageSize);
    return {
      campaign,
      recipients: recipients.items,
      recipientsTotal: recipients.total,
    };
  }

  deleteCampaign(id: number): boolean {
    try {
      return deleteCampaign(this.db, id);
    } catch (err) {
      if (err instanceof CampaignNotEditableError) {
        throw new AppError(409, 'CAMPAIGN_NOT_DELETABLE', err.message);
      }
      throw err;
    }
  }
}
