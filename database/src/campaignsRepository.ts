import { DatabaseSync } from 'node:sqlite';
import type {
  AudienceFilter,
  AudienceType,
  Campaign,
  CampaignListQuery,
  CampaignListResponse,
  CampaignMessageStatus,
  CampaignRecipient,
  CampaignStatus,
  CampaignVariableMappingItem,
  RenderedVariablesSnapshot,
  TemplateCategory,
} from '@eassyupaay/shared';
import { withTransaction } from './connection.js';

export interface CreateCampaignRecordInput {
  name: string;
  templateId: number | null;
  templateName: string;
  templateLanguage: string;
  templateCategory: TemplateCategory;
  wabaId: string;
  senderPhoneNumber: string;
  audienceType: AudienceType;
  audienceFilter: AudienceFilter;
  variableMapping: CampaignVariableMappingItem[];
  status: CampaignStatus;
  scheduledAt: string | null;
  estimatedRecipientCount: number;
  estimatedCost: number | null;
  currency: string | null;
  costRatePerMessage: number | null;
}

export interface CampaignRecipientSnapshotInput {
  contactId: number | null;
  recipientNameSnapshot: string;
  recipientPhoneSnapshot: string;
  renderedVariables: RenderedVariablesSnapshot;
  renderedMessageSnapshot: string;
}

export interface AudienceContactCandidate {
  id: number;
  name: string;
  phone: string;
  optedOut: boolean;
  suppressed: boolean;
}

export class CampaignNotFoundError extends Error {
  constructor(id: number) {
    super(`Campaign ${id} not found`);
    this.name = 'CampaignNotFoundError';
  }
}

export class CampaignNotEditableError extends Error {
  constructor(status: string) {
    super(`Campaign in ${status} status cannot be modified or deleted`);
    this.name = 'CampaignNotEditableError';
  }
}

interface RawCampaignRow {
  id: number;
  name: string;
  template_id: number | null;
  template_name: string;
  template_language: string;
  template_category: string;
  waba_id: string;
  sender_phone_number: string;
  audience_type: string;
  audience_filter: string;
  variable_mapping: string;
  status: string;
  scheduled_at: string | null;
  estimated_recipient_count: number;
  estimated_cost: number | null;
  currency: string | null;
  cost_rate_per_message: number | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  finished_at: string | null;
}

interface RawCampaignRecipientRow {
  id: number;
  campaign_id: number;
  contact_id: number | null;
  recipient_name_snapshot: string;
  recipient_phone_snapshot: string;
  rendered_variables: string;
  rendered_message_snapshot: string;
  ycloud_message_id: string | null;
  status: string;
  error_code: string | null;
  error_message: string | null;
  queued_at: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  failed_at: string | null;
  created_at: string;
}

const MUTABLE_CAMPAIGN_STATUSES = new Set<CampaignStatus>(['DRAFT', 'READY', 'SCHEDULED']);

function parseJsonSafe<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapCampaignRow(row: RawCampaignRow): Campaign {
  return {
    id: row.id,
    name: row.name,
    templateId: row.template_id,
    templateName: row.template_name,
    templateLanguage: row.template_language,
    templateCategory: row.template_category as TemplateCategory,
    wabaId: row.waba_id,
    senderPhoneNumber: row.sender_phone_number,
    audienceType: row.audience_type as AudienceType,
    audienceFilter: parseJsonSafe<AudienceFilter>(row.audience_filter, {}),
    variableMapping: parseJsonSafe<CampaignVariableMappingItem[]>(row.variable_mapping, []),
    status: row.status as CampaignStatus,
    scheduledAt: row.scheduled_at,
    estimatedRecipientCount: row.estimated_recipient_count,
    estimatedCost: row.estimated_cost,
    currency: row.currency,
    costRatePerMessage: row.cost_rate_per_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

function mapRecipientRow(row: RawCampaignRecipientRow): CampaignRecipient {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    contactId: row.contact_id,
    recipientNameSnapshot: row.recipient_name_snapshot,
    recipientPhoneSnapshot: row.recipient_phone_snapshot,
    renderedVariables: parseJsonSafe<RenderedVariablesSnapshot>(row.rendered_variables, {
      header: [],
      body: [],
      buttonUrls: [],
    }),
    renderedMessageSnapshot: row.rendered_message_snapshot,
    ycloudMessageId: row.ycloud_message_id,
    status: row.status as CampaignMessageStatus,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    queuedAt: row.queued_at,
    sentAt: row.sent_at,
    deliveredAt: row.delivered_at,
    readAt: row.read_at,
    failedAt: row.failed_at,
    createdAt: row.created_at,
  };
}

export function listAudienceContacts(
  db: DatabaseSync,
  options: { tags?: string[]; phones?: string[] } = {},
): AudienceContactCandidate[] {
  const baseSelect = `
    SELECT
      c.id,
      c.name,
      c.phone,
      c.opted_out,
      CASE WHEN s.phone IS NOT NULL THEN 1 ELSE 0 END AS suppressed
    FROM contacts c
    LEFT JOIN suppression s ON s.phone = c.phone
  `;

  if (options.phones) {
    const unique = [...new Set(options.phones)];
    if (unique.length === 0) return [];
    const results: AudienceContactCandidate[] = [];
    const chunkSize = 500;
    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = db
        .prepare(`${baseSelect} WHERE c.phone IN (${placeholders})`)
        .all(...chunk) as unknown as Array<{
        id: number;
        name: string;
        phone: string;
        opted_out: number;
        suppressed: number;
      }>;
      for (const r of rows) {
        results.push({
          id: r.id,
          name: r.name,
          phone: r.phone,
          optedOut: r.opted_out === 1,
          suppressed: r.suppressed === 1,
        });
      }
    }
    return results;
  }

  if (options.tags && options.tags.length > 0) {
    const cleanTags = [...new Set(options.tags.map((t) => t.trim()).filter(Boolean))];
    if (cleanTags.length === 0) return [];
    const placeholders = cleanTags.map(() => '?').join(',');
    const rows = db
      .prepare(
        `${baseSelect}
         WHERE EXISTS (
           SELECT 1 FROM json_each(c.tags) WHERE json_each.value IN (${placeholders})
         )
         ORDER BY c.id ASC`,
      )
      .all(...cleanTags) as unknown as Array<{
      id: number;
      name: string;
      phone: string;
      opted_out: number;
      suppressed: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      optedOut: r.opted_out === 1,
      suppressed: r.suppressed === 1,
    }));
  }

  const rows = db.prepare(`${baseSelect} ORDER BY c.id ASC`).all() as unknown as Array<{
    id: number;
    name: string;
    phone: string;
    opted_out: number;
    suppressed: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    optedOut: r.opted_out === 1,
    suppressed: r.suppressed === 1,
  }));
}

export function getCampaignById(db: DatabaseSync, id: number): Campaign | null {
  const row = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as
    | RawCampaignRow
    | undefined;
  return row ? mapCampaignRow(row) : null;
}

export function listCampaigns(
  db: DatabaseSync,
  query: Partial<CampaignListQuery> = {},
): CampaignListResponse {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (query.status) {
    conditions.push('status = ?');
    params.push(query.status);
  }
  if (query.search && query.search.trim().length > 0) {
    conditions.push('(name LIKE ? OR template_name LIKE ?)');
    const term = `%${query.search.trim()}%`;
    params.push(term, term);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM campaigns ${where}`)
    .get(...params) as { total: number };
  const rows = db
    .prepare(`SELECT * FROM campaigns ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, offset) as unknown as RawCampaignRow[];

  return {
    items: rows.map(mapCampaignRow),
    total: Number(totalRow.total),
    page,
    pageSize,
  };
}

export function listCampaignRecipients(
  db: DatabaseSync,
  campaignId: number,
  page = 1,
  pageSize = 50,
): { items: CampaignRecipient[]; total: number } {
  const safePage = Math.max(1, page);
  const safeSize = Math.min(200, Math.max(1, pageSize));
  const offset = (safePage - 1) * safeSize;

  const totalRow = db
    .prepare('SELECT COUNT(*) AS total FROM campaign_messages WHERE campaign_id = ?')
    .get(campaignId) as { total: number };

  const rows = db
    .prepare('SELECT * FROM campaign_messages WHERE campaign_id = ? ORDER BY id ASC LIMIT ? OFFSET ?')
    .all(campaignId, safeSize, offset) as unknown as RawCampaignRecipientRow[];

  return {
    items: rows.map(mapRecipientRow),
    total: Number(totalRow.total),
  };
}

function insertRecipients(
  db: DatabaseSync,
  campaignId: number,
  recipients: CampaignRecipientSnapshotInput[],
): void {
  const stmt = db.prepare(
    `INSERT INTO campaign_messages (
      campaign_id,
      contact_id,
      recipient_name_snapshot,
      recipient_phone_snapshot,
      rendered_variables,
      rendered_message_snapshot,
      status
    ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING')`,
  );

  for (const r of recipients) {
    stmt.run(
      campaignId,
      r.contactId,
      r.recipientNameSnapshot,
      r.recipientPhoneSnapshot,
      JSON.stringify(r.renderedVariables),
      r.renderedMessageSnapshot,
    );
  }
}

export function createCampaignWithRecipients(
  db: DatabaseSync,
  input: CreateCampaignRecordInput,
  recipients: CampaignRecipientSnapshotInput[],
): Campaign {
  return withTransaction(db, () => {
    const info = db
      .prepare(
        `INSERT INTO campaigns (
          name,
          template_id,
          template_name,
          template_language,
          template_category,
          waba_id,
          sender_phone_number,
          audience_type,
          audience_filter,
          variable_mapping,
          status,
          scheduled_at,
          estimated_recipient_count,
          estimated_cost,
          currency,
          cost_rate_per_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.name.trim(),
        input.templateId,
        input.templateName,
        input.templateLanguage,
        input.templateCategory,
        input.wabaId,
        input.senderPhoneNumber,
        input.audienceType,
        JSON.stringify(input.audienceFilter),
        JSON.stringify(input.variableMapping),
        input.status,
        input.scheduledAt,
        input.estimatedRecipientCount,
        input.estimatedCost,
        input.currency,
        input.costRatePerMessage,
      );

    const campaignId = Number(info.lastInsertRowid);
    insertRecipients(db, campaignId, recipients);
    return getCampaignById(db, campaignId)!;
  });
}

export function updateCampaignWithRecipients(
  db: DatabaseSync,
  id: number,
  input: CreateCampaignRecordInput,
  recipients: CampaignRecipientSnapshotInput[],
): Campaign {
  return withTransaction(db, () => {
    const current = getCampaignById(db, id);
    if (!current) {
      throw new CampaignNotFoundError(id);
    }
    if (!MUTABLE_CAMPAIGN_STATUSES.has(current.status)) {
      throw new CampaignNotEditableError(current.status);
    }

    db.prepare(
      `UPDATE campaigns
       SET name = ?,
           template_id = ?,
           template_name = ?,
           template_language = ?,
           template_category = ?,
           waba_id = ?,
           sender_phone_number = ?,
           audience_type = ?,
           audience_filter = ?,
           variable_mapping = ?,
           status = ?,
           scheduled_at = ?,
           estimated_recipient_count = ?,
           estimated_cost = ?,
           currency = ?,
           cost_rate_per_message = ?,
           updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      input.name.trim(),
      input.templateId,
      input.templateName,
      input.templateLanguage,
      input.templateCategory,
      input.wabaId,
      input.senderPhoneNumber,
      input.audienceType,
      JSON.stringify(input.audienceFilter),
      JSON.stringify(input.variableMapping),
      input.status,
      input.scheduledAt,
      input.estimatedRecipientCount,
      input.estimatedCost,
      input.currency,
      input.costRatePerMessage,
      id,
    );

    db.prepare('DELETE FROM campaign_messages WHERE campaign_id = ?').run(id);
    insertRecipients(db, id, recipients);
    return getCampaignById(db, id)!;
  });
}

export function deleteCampaign(db: DatabaseSync, id: number): boolean {
  return withTransaction(db, () => {
    const current = getCampaignById(db, id);
    if (!current) {
      return false;
    }
    if (!MUTABLE_CAMPAIGN_STATUSES.has(current.status)) {
      throw new CampaignNotEditableError(current.status);
    }
    const res = db.prepare('DELETE FROM campaigns WHERE id = ?').run(id);
    return res.changes > 0;
  });
}
