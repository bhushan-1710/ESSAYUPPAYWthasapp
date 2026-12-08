import { z } from 'zod';
import { TemplateCategorySchema, TemplateStatusSchema } from './templates.js';

export const CampaignStatusSchema = z.enum([
  'DRAFT',
  'READY',
  'SCHEDULED',
  'RUNNING',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
  'FAILED',
]);
export type CampaignStatus = z.infer<typeof CampaignStatusSchema>;

export const AudienceTypeSchema = z.enum(['ALL', 'TAGS', 'PASTED']);
export type AudienceType = z.infer<typeof AudienceTypeSchema>;

export const VariableSourceFieldSchema = z.enum(['name', 'phone', 'static']);
export type VariableSourceField = z.infer<typeof VariableSourceFieldSchema>;

export const CampaignVariableMappingItemSchema = z.object({
  component: z.enum(['HEADER', 'BODY', 'BUTTON_URL']),
  index: z.number().int().positive(),
  sourceField: VariableSourceFieldSchema,
  fallback: z.string().max(500).default(''),
});
export type CampaignVariableMappingItem = z.infer<typeof CampaignVariableMappingItemSchema>;

export const AudienceFilterSchema = z.object({
  tags: z.array(z.string().trim().min(1).max(50)).max(50).optional(),
  pastedRaw: z.string().max(250_000).optional(),
});
export type AudienceFilter = z.infer<typeof AudienceFilterSchema>;

export const CampaignPreparationModeSchema = z.enum(['DRAFT', 'READY', 'SCHEDULED']);
export type CampaignPreparationMode = z.infer<typeof CampaignPreparationModeSchema>;

export const CampaignPreviewRequestSchema = z.object({
  templateWabaId: z.string().trim().min(1),
  templateName: z.string().trim().min(1),
  templateLanguage: z.string().trim().min(1),
  audienceType: AudienceTypeSchema,
  audienceFilter: AudienceFilterSchema.default({}),
  variableMapping: z.array(CampaignVariableMappingItemSchema).default([]),
  mode: CampaignPreparationModeSchema.default('READY'),
  scheduledAtIst: z.string().trim().optional(),
});
export type CampaignPreviewRequest = z.infer<typeof CampaignPreviewRequestSchema>;

export const CreateCampaignSchema = CampaignPreviewRequestSchema.extend({
  name: z.string().trim().min(1, 'Campaign name is required').max(200),
});
export type CreateCampaignDto = z.infer<typeof CreateCampaignSchema>;

export const UpdateCampaignSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name cannot be empty').max(200).optional(),
  templateWabaId: z.string().trim().min(1).optional(),
  templateName: z.string().trim().min(1).optional(),
  templateLanguage: z.string().trim().min(1).optional(),
  audienceType: AudienceTypeSchema.optional(),
  audienceFilter: AudienceFilterSchema.optional(),
  variableMapping: z.array(CampaignVariableMappingItemSchema).optional(),
  mode: CampaignPreparationModeSchema.optional(),
  scheduledAtIst: z.string().trim().nullable().optional(),
});
export type UpdateCampaignDto = z.infer<typeof UpdateCampaignSchema>;

export const CampaignMessageStatusSchema = z.enum([
  'PENDING',
  'QUEUED',
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
  'SKIPPED',
]);
export type CampaignMessageStatus = z.infer<typeof CampaignMessageStatusSchema>;

export const RenderedVariablesSnapshotSchema = z.object({
  header: z.array(z.string()).default([]),
  body: z.array(z.string()).default([]),
  buttonUrls: z.array(z.string()).default([]),
});
export type RenderedVariablesSnapshot = z.infer<typeof RenderedVariablesSnapshotSchema>;

export const CampaignRecipientSchema = z.object({
  id: z.number().int().positive(),
  campaignId: z.number().int().positive(),
  contactId: z.number().int().positive().nullable(),
  recipientNameSnapshot: z.string(),
  recipientPhoneSnapshot: z.string(),
  renderedVariables: RenderedVariablesSnapshotSchema,
  renderedMessageSnapshot: z.string(),
  ycloudMessageId: z.string().nullable(),
  status: CampaignMessageStatusSchema,
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  queuedAt: z.string().nullable(),
  sentAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  readAt: z.string().nullable(),
  failedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type CampaignRecipient = z.infer<typeof CampaignRecipientSchema>;

export const CampaignSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  templateId: z.number().int().positive().nullable(),
  templateName: z.string(),
  templateLanguage: z.string(),
  templateCategory: TemplateCategorySchema,
  wabaId: z.string(),
  senderPhoneNumber: z.string(),
  audienceType: AudienceTypeSchema,
  audienceFilter: AudienceFilterSchema,
  variableMapping: z.array(CampaignVariableMappingItemSchema),
  status: CampaignStatusSchema,
  scheduledAt: z.string().nullable(),
  estimatedRecipientCount: z.number().int().nonnegative(),
  estimatedCost: z.number().nonnegative().nullable(),
  currency: z.string().nullable(),
  costRatePerMessage: z.number().nonnegative().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});
export type Campaign = z.infer<typeof CampaignSchema>;

export const ExcludedRecipientItemSchema = z.object({
  rawInput: z.string(),
  phone: z.string().nullable(),
  reason: z.enum([
    'opted_out',
    'suppressed',
    'invalid_phone',
    'duplicate',
    'not_in_contacts',
    'unresolved_variable',
  ]),
  detail: z.string(),
});
export type ExcludedRecipientItem = z.infer<typeof ExcludedRecipientItemSchema>;

export const CampaignMessagePreviewItemSchema = z.object({
  recipientName: z.string(),
  recipientPhone: z.string(),
  renderedHeader: z.string().nullable(),
  renderedBody: z.string(),
  renderedFooter: z.string().nullable(),
  renderedButtons: z.array(z.string()),
  resolvedVariables: RenderedVariablesSnapshotSchema,
});
export type CampaignMessagePreviewItem = z.infer<typeof CampaignMessagePreviewItemSchema>;

export const CampaignCostEstimateSchema = z.object({
  available: z.boolean(),
  ratePerMessage: z.number().nonnegative().nullable(),
  totalCost: z.number().nonnegative().nullable(),
  currency: z.string().nullable(),
  note: z.string(),
});
export type CampaignCostEstimate = z.infer<typeof CampaignCostEstimateSchema>;

export const CampaignPreviewResponseSchema = z.object({
  template: z.object({
    id: z.number().int().positive().nullable(),
    wabaId: z.string(),
    name: z.string(),
    language: z.string(),
    category: TemplateCategorySchema,
    status: TemplateStatusSchema,
    requiredVariables: z.array(
      z.object({
        component: z.enum(['HEADER', 'BODY', 'BUTTON_URL']),
        index: z.number().int().positive(),
      }),
    ),
  }),
  sender: z.object({
    wabaId: z.string(),
    phoneNumber: z.string(),
  }),
  audienceSummary: z.object({
    totalCandidates: z.number().int().nonnegative(),
    matchedContacts: z.number().int().nonnegative(),
    eligibleCount: z.number().int().nonnegative(),
    excludedOptedOut: z.number().int().nonnegative(),
    excludedSuppressed: z.number().int().nonnegative(),
    excludedInvalid: z.number().int().nonnegative(),
    excludedDuplicate: z.number().int().nonnegative(),
    excludedNotFound: z.number().int().nonnegative(),
    excludedUnresolvedVariables: z.number().int().nonnegative(),
  }),
  excludedSamples: z.array(ExcludedRecipientItemSchema),
  previews: z.array(CampaignMessagePreviewItemSchema),
  costEstimate: CampaignCostEstimateSchema,
  scheduledAtUtc: z.string().nullable(),
});
export type CampaignPreviewResponse = z.infer<typeof CampaignPreviewResponseSchema>;

export const CampaignListQuerySchema = z.object({
  status: CampaignStatusSchema.optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type CampaignListQuery = z.infer<typeof CampaignListQuerySchema>;

export const CampaignListResponseSchema = z.object({
  items: z.array(CampaignSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
});
export type CampaignListResponse = z.infer<typeof CampaignListResponseSchema>;

export const CampaignDetailResponseSchema = z.object({
  campaign: CampaignSchema,
  recipients: z.array(CampaignRecipientSchema),
  recipientsTotal: z.number().int().nonnegative(),
});
export type CampaignDetailResponse = z.infer<typeof CampaignDetailResponseSchema>;
