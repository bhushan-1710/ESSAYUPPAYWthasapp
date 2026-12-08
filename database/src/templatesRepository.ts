import { DatabaseSync } from 'node:sqlite';
import type {
  SyncedTemplateComponent,
  TemplateCategory,
  TemplateListQuery,
  TemplateQuality,
  TemplateStatus,
  WhatsAppTemplate,
} from '@eassyupaay/shared';
import { withTransaction } from './connection.js';

interface RawTemplateRow {
  id: number;
  official_template_id: string | null;
  waba_id: string;
  name: string;
  language: string;
  category: string;
  sub_category: string | null;
  components: string;
  status: string;
  quality_rating: string | null;
  rejection_reason: string | null;
  previous_category: string | null;
  message_send_ttl_seconds: number | null;
  created_at: string;
  updated_at: string;
  last_synced_at: string | null;
}

function mapTemplateRow(row: RawTemplateRow): WhatsAppTemplate {
  let components: SyncedTemplateComponent[] = [];
  try {
    const parsed = JSON.parse(row.components) as unknown;
    if (Array.isArray(parsed)) {
      components = parsed as SyncedTemplateComponent[];
    }
  } catch {
    components = [];
  }

  return {
    id: row.id,
    officialTemplateId: row.official_template_id,
    wabaId: row.waba_id,
    name: row.name,
    language: row.language,
    category: row.category as TemplateCategory,
    subCategory: row.sub_category,
    components,
    status: row.status as TemplateStatus,
    qualityRating: row.quality_rating as TemplateQuality | null,
    rejectionReason: row.rejection_reason,
    previousCategory: row.previous_category as TemplateCategory | null,
    messageSendTtlSeconds: row.message_send_ttl_seconds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastSyncedAt: row.last_synced_at,
  };
}

export function getTemplate(
  db: DatabaseSync,
  wabaId: string,
  name: string,
  language: string,
): WhatsAppTemplate | null {
  const row = db
    .prepare('SELECT * FROM templates WHERE waba_id = ? AND name = ? AND language = ?')
    .get(wabaId, name, language) as RawTemplateRow | undefined;
  return row ? mapTemplateRow(row) : null;
}

export function listTemplates(
  db: DatabaseSync,
  filter: TemplateListQuery = {},
): WhatsAppTemplate[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filter.wabaId) {
    conditions.push('waba_id = ?');
    params.push(filter.wabaId);
  }
  if (filter.eligibleOnly) {
    conditions.push("status = 'APPROVED'");
  } else if (filter.status) {
    conditions.push('status = ?');
    params.push(filter.status);
  }
  if (filter.category) {
    conditions.push('category = ?');
    params.push(filter.category);
  }
  if (filter.language) {
    conditions.push('language = ?');
    params.push(filter.language);
  }
  if (filter.search && filter.search.trim().length > 0) {
    conditions.push('name LIKE ?');
    params.push(`%${filter.search.trim()}%`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM templates ${where} ORDER BY updated_at DESC, id DESC`)
    .all(...params) as unknown as RawTemplateRow[];
  return rows.map(mapTemplateRow);
}

export function getLastTemplateSyncTime(db: DatabaseSync, wabaId?: string): string | null {
  const row = (
    wabaId
      ? db
          .prepare('SELECT MAX(last_synced_at) AS last_synced FROM templates WHERE waba_id = ?')
          .get(wabaId)
      : db.prepare('SELECT MAX(last_synced_at) AS last_synced FROM templates').get()
  ) as { last_synced: string | null } | undefined;
  return row?.last_synced ?? null;
}

export function upsertTemplate(
  db: DatabaseSync,
  template: WhatsAppTemplate,
  syncedAt: string | null = new Date().toISOString(),
): WhatsAppTemplate {
  db.prepare(
    `INSERT INTO templates (
      official_template_id,
      waba_id,
      name,
      language,
      category,
      sub_category,
      components,
      status,
      quality_rating,
      rejection_reason,
      previous_category,
      message_send_ttl_seconds,
      last_synced_at,
      updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(waba_id, name, language) DO UPDATE SET
      official_template_id = COALESCE(excluded.official_template_id, templates.official_template_id),
      category = excluded.category,
      sub_category = excluded.sub_category,
      components = excluded.components,
      status = excluded.status,
      quality_rating = excluded.quality_rating,
      rejection_reason = excluded.rejection_reason,
      previous_category = excluded.previous_category,
      message_send_ttl_seconds = excluded.message_send_ttl_seconds,
      last_synced_at = COALESCE(excluded.last_synced_at, templates.last_synced_at),
      updated_at = datetime('now')`,
  ).run(
    template.officialTemplateId ?? null,
    template.wabaId,
    template.name,
    template.language,
    template.category,
    template.subCategory ?? null,
    JSON.stringify(template.components),
    template.status ?? 'PENDING',
    template.qualityRating ?? null,
    template.rejectionReason ?? null,
    template.previousCategory ?? null,
    template.messageSendTtlSeconds ?? null,
    syncedAt,
  );

  return getTemplate(db, template.wabaId, template.name, template.language)!;
}

export function markTemplateDeleted(
  db: DatabaseSync,
  wabaId: string,
  name: string,
  language: string,
): boolean {
  const result = db
    .prepare(
      `UPDATE templates
       SET status = 'DELETED', updated_at = datetime('now')
       WHERE waba_id = ? AND name = ? AND language = ?`,
    )
    .run(wabaId, name, language);
  return result.changes > 0;
}

/**
 * Synchronizes all remote templates for a WABA inside one transaction.
 * Marks locally cached templates missing from remote as DELETED without deleting history.
 */
export function syncTemplatesForWaba(
  db: DatabaseSync,
  wabaId: string,
  remoteTemplates: WhatsAppTemplate[],
  syncedAt: string = new Date().toISOString(),
): { synced: number; markedDeleted: number } {
  return withTransaction(db, () => {
    const remoteKeys = new Set<string>();
    for (const tpl of remoteTemplates) {
      upsertTemplate(db, tpl, syncedAt);
      remoteKeys.add(`${tpl.name}\u0000${tpl.language}`);
    }

    const existingRows = db
      .prepare("SELECT name, language FROM templates WHERE waba_id = ? AND status != 'DELETED'")
      .all(wabaId) as Array<{ name: string; language: string }>;

    let markedDeleted = 0;
    const markStmt = db.prepare(
      `UPDATE templates
       SET status = 'DELETED', last_synced_at = ?, updated_at = datetime('now')
       WHERE waba_id = ? AND name = ? AND language = ?`,
    );

    for (const row of existingRows) {
      if (!remoteKeys.has(`${row.name}\u0000${row.language}`)) {
        const res = markStmt.run(syncedAt, wabaId, row.name, row.language);
        markedDeleted += Number(res.changes);
      }
    }

    return { synced: remoteTemplates.length, markedDeleted };
  });
}
