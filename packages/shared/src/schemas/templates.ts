import { z } from 'zod';

export const TemplateCategorySchema = z.enum(['MARKETING', 'UTILITY', 'AUTHENTICATION']);
export type TemplateCategory = z.infer<typeof TemplateCategorySchema>;

export const TemplateStatusSchema = z.enum([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'PAUSED',
  'DISABLED',
  'ARCHIVED',
  'IN_APPEAL',
  'DELETED',
]);
export type TemplateStatus = z.infer<typeof TemplateStatusSchema>;

export const TemplateQualitySchema = z.enum(['GREEN', 'YELLOW', 'RED', 'UNKNOWN']);
export type TemplateQuality = z.infer<typeof TemplateQualitySchema>;

export const TemplateButtonSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('QUICK_REPLY'),
    text: z.string().trim().min(1, 'Button label is required').max(25, 'Button label max 25 characters'),
  }),
  z.object({
    type: z.literal('URL'),
    text: z.string().trim().min(1, 'Button label is required').max(25, 'Button label max 25 characters'),
    url: z.string().trim().url('Button URL must be a valid http/https URL').max(2000),
    example: z.array(z.string().url()).max(1).optional(),
  }),
  z.object({
    type: z.literal('PHONE_NUMBER'),
    text: z.string().trim().min(1, 'Button label is required').max(25, 'Button label max 25 characters'),
    phone_number: z
      .string()
      .trim()
      .regex(/^\+?\d{7,20}$/, 'Phone number must be 7-20 digits (optional +)'),
  }),
]);

export type TemplateButton = z.infer<typeof TemplateButtonSchema>;

export const HeaderComponentSchema = z.object({
  type: z.literal('HEADER'),
  format: z.enum(['TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT']),
  text: z.string().max(60, 'Header text max 60 characters').optional(),
  example: z
    .object({
      header_text: z.array(z.string()).optional(),
      header_handle: z.array(z.string()).optional(),
    })
    .optional(),
});

export const BodyComponentSchema = z.object({
  type: z.literal('BODY'),
  text: z.string().trim().min(1, 'Body text is required').max(1024, 'Body text max 1024 characters'),
  example: z
    .object({
      body_text: z.array(z.array(z.string())).optional(),
    })
    .optional(),
});

export const FooterComponentSchema = z.object({
  type: z.literal('FOOTER'),
  text: z.string().trim().min(1, 'Footer text cannot be empty').max(60, 'Footer text max 60 characters'),
});

export const ButtonsComponentSchema = z.object({
  type: z.literal('BUTTONS'),
  buttons: z.array(TemplateButtonSchema).min(1).max(10, 'Maximum 10 buttons allowed'),
});

// Permissive fallback for unknown/future YCloud component types during sync
export const UnknownTemplateComponentSchema = z
  .object({
    type: z.string().min(1),
  })
  .passthrough();

export const TemplateComponentSchema = z.union([
  HeaderComponentSchema,
  BodyComponentSchema,
  FooterComponentSchema,
  ButtonsComponentSchema,
]);

export type TemplateComponent = z.infer<typeof TemplateComponentSchema>;
export type HeaderComponent = z.infer<typeof HeaderComponentSchema>;
export type BodyComponent = z.infer<typeof BodyComponentSchema>;
export type FooterComponent = z.infer<typeof FooterComponentSchema>;
export type ButtonsComponent = z.infer<typeof ButtonsComponentSchema>;

export const SyncedTemplateComponentSchema = z.union([
  TemplateComponentSchema,
  UnknownTemplateComponentSchema,
]);
export type SyncedTemplateComponent = z.infer<typeof SyncedTemplateComponentSchema>;

export const TEMPLATE_NAME_REGEX = /^[a-z0-9_]{1,512}$/;

export const WhatsAppTemplateSchema = z.object({
  id: z.number().int().positive().optional(),
  officialTemplateId: z.string().nullable().optional(),
  wabaId: z.string().min(1),
  name: z.string().min(1),
  language: z.string().min(1),
  category: TemplateCategorySchema,
  subCategory: z.string().nullable().optional(),
  components: z.array(SyncedTemplateComponentSchema),
  status: TemplateStatusSchema.optional().default('PENDING'),
  qualityRating: TemplateQualitySchema.nullable().optional(),
  rejectionReason: z.string().nullable().optional(),
  previousCategory: TemplateCategorySchema.nullable().optional(),
  messageSendTtlSeconds: z.number().int().positive().nullable().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  lastSyncedAt: z.string().nullable().optional(),
});

export type WhatsAppTemplate = z.infer<typeof WhatsAppTemplateSchema>;

export const CreateTemplateSchema = z.object({
  wabaId: z.string().trim().min(1, 'WABA ID is required'),
  name: z
    .string()
    .trim()
    .regex(
      TEMPLATE_NAME_REGEX,
      'Template name must use lowercase letters, numbers, and underscores only (1-512 chars)',
    ),
  language: z
    .string()
    .trim()
    .regex(/^[a-z]{2}(_[A-Z]{2})?$/, 'Language must be a valid locale like en, en_US, hi, mr'),
  category: TemplateCategorySchema,
  subCategory: z.string().trim().min(1).max(64).optional(),
  components: z.array(TemplateComponentSchema).min(1, 'Body component is required'),
  messageSendTtlSeconds: z.number().int().min(30).max(2592000).optional(),
});

export type CreateTemplateDto = z.infer<typeof CreateTemplateSchema>;

export const UpdateTemplateSchema = z.object({
  category: TemplateCategorySchema.optional(),
  components: z.array(TemplateComponentSchema).min(1, 'Full components array is required'),
  messageSendTtlSeconds: z.number().int().min(30).max(2592000).optional(),
});

export type UpdateTemplateDto = z.infer<typeof UpdateTemplateSchema>;

export const TemplateListQuerySchema = z.object({
  wabaId: z.string().trim().optional(),
  status: TemplateStatusSchema.optional(),
  category: TemplateCategorySchema.optional(),
  language: z.string().trim().optional(),
  search: z.string().trim().optional(),
  eligibleOnly: z.coerce.boolean().optional(),
});

export type TemplateListQuery = z.infer<typeof TemplateListQuerySchema>;

export const TemplateListResponseSchema = z.object({
  items: z.array(WhatsAppTemplateSchema),
  total: z.number().int().nonnegative(),
  lastSyncedAt: z.string().nullable(),
});

export type TemplateListResponse = z.infer<typeof TemplateListResponseSchema>;

export const TemplateSyncResponseSchema = z.object({
  synced: z.number().int().nonnegative(),
  markedDeleted: z.number().int().nonnegative(),
  lastSyncedAt: z.string(),
  warning: z.string().optional(),
});

export type TemplateSyncResponse = z.infer<typeof TemplateSyncResponseSchema>;

export function isTemplateCampaignEligible(status: TemplateStatus | undefined): boolean {
  return status === 'APPROVED';
}
