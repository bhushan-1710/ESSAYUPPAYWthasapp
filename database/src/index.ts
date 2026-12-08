export { openDatabase, withTransaction } from './connection.js';
export { runMigrations, type MigrationResult } from './migrator.js';
export { getDatabaseHealth, type DatabaseHealth } from './healthRepository.js';
export {
  bulkInsertContacts,
  ContactNotFoundError,
  createContact,
  deleteContact,
  DuplicatePhoneError,
  findExistingAndSuppressedPhones,
  getContactById,
  getContactByPhone,
  isPhoneSuppressed,
  listAllTags,
  listContacts,
  ResubscriptionRequiredError,
  resubscribeContact,
  updateContact,
  type BulkImportContactRow,
  type BulkImportResult,
  type ContactRecord,
  type CreateContactInput,
  type ListContactsFilter,
  type PaginatedContacts,
  type UpdateContactInput,
} from './contactsRepository.js';
export {
  DEFAULT_COST_TABLE,
  DEFAULT_SETTINGS,
  getEncryptedCredential,
  getSettings,
  hasEncryptedCredential,
  saveEncryptedCredential,
  updateSettings,
} from './settingsRepository.js';
export {
  getLastTemplateSyncTime,
  getTemplate,
  listTemplates,
  markTemplateDeleted,
  syncTemplatesForWaba,
  upsertTemplate,
} from './templatesRepository.js';
export {
  CampaignNotEditableError,
  CampaignNotFoundError,
  createCampaignWithRecipients,
  deleteCampaign,
  getCampaignById,
  listAudienceContacts,
  listCampaignRecipients,
  listCampaigns,
  updateCampaignWithRecipients,
  type AudienceContactCandidate,
  type CampaignRecipientSnapshotInput,
  type CreateCampaignRecordInput,
} from './campaignsRepository.js';
