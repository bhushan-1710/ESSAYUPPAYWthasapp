import { z } from 'zod';

export const CostTableSchema = z.object({
  marketing: z.number().nonnegative().finite(),
  utility: z.number().nonnegative().finite(),
  authentication: z.number().nonnegative().finite(),
  currency: z.string().trim().min(1).max(10),
});

export type CostTable = z.infer<typeof CostTableSchema>;

export const AppSettingsSchema = z.object({
  defaultCountryCode: z
    .string()
    .trim()
    .regex(/^\+\d{1,4}$/, 'Country code must start with + followed by 1 to 4 digits'),
  costTable: CostTableSchema,
  backupFolder: z.string().trim().min(1, 'Backup folder is required').max(500),
  selectedWabaId: z.string().trim().min(1).nullable(),
  selectedPhoneNumber: z.string().trim().min(1).nullable(),
  hasApiKey: z.boolean(),
});

export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const UpdateSettingsSchema = z.object({
  defaultCountryCode: z
    .string()
    .trim()
    .regex(/^\+\d{1,4}$/, 'Country code must start with + followed by 1 to 4 digits')
    .optional(),
  costTable: CostTableSchema.optional(),
  backupFolder: z.string().trim().min(1).max(500).optional(),
  selectedWabaId: z.string().trim().min(1).nullable().optional(),
  selectedPhoneNumber: z.string().trim().min(1).nullable().optional(),
});

export type UpdateSettingsDto = z.infer<typeof UpdateSettingsSchema>;

export const SaveCredentialSchema = z.object({
  apiKey: z.string().trim().min(8, 'API key is too short').max(512),
});

export type SaveCredentialDto = z.infer<typeof SaveCredentialSchema>;

export const YCloudWabaSchema = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  accountReviewStatus: z.string().optional(),
  primaryBusinessLocation: z.string().optional(),
  whatsappBusinessManagerMessagingLimit: z.string().optional(),
});

export type YCloudWaba = z.infer<typeof YCloudWabaSchema>;

export const YCloudPhoneNumberSchema = z.object({
  phoneNumber: z.string().min(1),
  wabaId: z.string().min(1),
  verifiedName: z.string().optional(),
  status: z.string().optional(),
  qualityRating: z.string().optional(),
  messagingLimit: z.string().optional(),
});

export type YCloudPhoneNumber = z.infer<typeof YCloudPhoneNumberSchema>;

export const YCloudBalanceSchema = z.object({
  amount: z.number().finite(),
  currency: z.string().min(1),
});

export type YCloudBalance = z.infer<typeof YCloudBalanceSchema>;

export const YCloudConnectionTestResponseSchema = z.object({
  connected: z.boolean(),
  wabaAccounts: z.array(YCloudWabaSchema),
  phoneNumbers: z.array(YCloudPhoneNumberSchema),
});

export type YCloudConnectionTestResponse = z.infer<typeof YCloudConnectionTestResponseSchema>;
