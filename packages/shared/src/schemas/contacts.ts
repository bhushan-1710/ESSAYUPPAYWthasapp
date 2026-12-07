import { z } from 'zod';

export const ContactSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  phone: z.string().min(1),
  tags: z.array(z.string()),
  optedOut: z.boolean(),
  suppressed: z.boolean(),
  source: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type Contact = z.infer<typeof ContactSchema>;

export const CreateContactSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  phone: z.string().trim().min(1, 'Phone number is required').max(40),
  tags: z.array(z.string().trim().min(1).max(50)).max(25).default([]),
  optedOut: z.boolean().default(false),
});

export type CreateContactInputDto = z.infer<typeof CreateContactSchema>;

export const UpdateContactSchema = z.object({
  name: z.string().trim().min(1, 'Name cannot be empty').max(200).optional(),
  phone: z.string().trim().min(1, 'Phone number cannot be empty').max(40).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(25).optional(),
  optedOut: z.boolean().optional(),
});

export type UpdateContactInputDto = z.infer<typeof UpdateContactSchema>;

export const ResubscribeContactSchema = z.object({
  confirmed: z.literal(true, {
    errorMap: () => ({ message: 'Explicit confirmation is required to resubscribe' }),
  }),
  reason: z.string().trim().min(3, 'Please provide a reason (min 3 characters)').max(300),
});

export type ResubscribeContactDto = z.infer<typeof ResubscribeContactSchema>;

export const ContactListQuerySchema = z.object({
  search: z.string().trim().optional(),
  tag: z.string().trim().optional(),
  optedOut: z.enum(['all', 'opted_out', 'active']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ContactListQuery = z.infer<typeof ContactListQuerySchema>;

export const ContactListResponseSchema = z.object({
  items: z.array(ContactSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
});

export type ContactListResponse = z.infer<typeof ContactListResponseSchema>;

export const ImportColumnMappingSchema = z.object({
  nameColumn: z.string().trim().min(1).optional(),
  phoneColumn: z.string().trim().min(1).optional(),
  tagsColumn: z.string().trim().min(1).optional(),
});

export type ImportColumnMapping = z.infer<typeof ImportColumnMappingSchema>;

export const ImportRowClassificationSchema = z.enum([
  'valid',
  'valid_suppressed',
  'missing_name',
  'invalid_phone',
  'duplicate_in_file',
  'already_in_db',
]);

export type ImportRowClassification = z.infer<typeof ImportRowClassificationSchema>;

export const ImportRowIssueSchema = z.object({
  rowNumber: z.number().int().positive(),
  rawName: z.string(),
  rawPhone: z.string(),
  normalizedPhone: z.string().nullable(),
  classification: ImportRowClassificationSchema,
  reason: z.string(),
});

export type ImportRowIssue = z.infer<typeof ImportRowIssueSchema>;

export const ImportValidationReportSchema = z.object({
  importToken: z.string().min(1),
  expiresAt: z.string().datetime(),
  fileName: z.string().min(1),
  fileType: z.enum(['csv', 'xlsx']),
  detectedColumns: z.array(z.string()),
  mapping: z.object({
    nameColumn: z.string().nullable(),
    phoneColumn: z.string().nullable(),
    tagsColumn: z.string().nullable(),
  }),
  needsManualMapping: z.boolean(),
  summary: z.object({
    totalRows: z.number().int().nonnegative(),
    validContacts: z.number().int().nonnegative(),
    invalidPhoneNumbers: z.number().int().nonnegative(),
    duplicateInFile: z.number().int().nonnegative(),
    alreadyInDatabase: z.number().int().nonnegative(),
    suppressedNumbers: z.number().int().nonnegative(),
    missingNames: z.number().int().nonnegative(),
    rowsRequiringCorrection: z.number().int().nonnegative(),
  }),
  issues: z.array(ImportRowIssueSchema),
});

export type ImportValidationReport = z.infer<typeof ImportValidationReportSchema>;

export const ImportConfirmRequestSchema = z.object({
  importToken: z.string().min(1, 'Import token is required'),
});

export const ImportConfirmResponseSchema = z.object({
  inserted: z.number().int().nonnegative(),
  insertedSuppressed: z.number().int().nonnegative(),
  skippedExisting: z.number().int().nonnegative(),
  totalProcessed: z.number().int().nonnegative(),
});

export type ImportConfirmResponse = z.infer<typeof ImportConfirmResponseSchema>;
