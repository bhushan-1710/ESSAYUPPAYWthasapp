import { DatabaseSync } from 'node:sqlite';
import { withTransaction } from './connection.js';

export interface ContactRecord {
  id: number;
  name: string;
  phone: string;
  tags: string[];
  optedOut: boolean;
  suppressed: boolean;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface ListContactsFilter {
  search?: string;
  tag?: string;
  optedOut?: boolean;
  page?: number;
  pageSize?: number;
}

export interface PaginatedContacts {
  items: ContactRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateContactInput {
  name: string;
  phone: string;
  tags?: string[];
  optedOut?: boolean;
  source?: string;
}

export interface UpdateContactInput {
  name?: string;
  phone?: string;
  tags?: string[];
  optedOut?: boolean;
}

export interface BulkImportContactRow {
  name: string;
  phone: string;
  tags: string[];
}

export interface BulkImportResult {
  inserted: number;
  insertedSuppressed: number;
  skippedExisting: number;
}

export class DuplicatePhoneError extends Error {
  constructor(phone: string) {
    super(`A contact with phone ${phone} already exists`);
    this.name = 'DuplicatePhoneError';
  }
}

export class ContactNotFoundError extends Error {
  constructor(id: number) {
    super(`Contact ${id} not found`);
    this.name = 'ContactNotFoundError';
  }
}

export class ResubscriptionRequiredError extends Error {
  constructor() {
    super('Opted-out or suppressed contacts require explicit resubscription confirmation');
    this.name = 'ResubscriptionRequiredError';
  }
}

interface RawContactRow {
  id: number;
  name: string;
  phone: string;
  tags: string;
  opted_out: number;
  suppressed: number;
  source: string;
  created_at: string;
  updated_at: string;
}

function normalizeTags(tags: string[] = []): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of tags) {
    const trimmed = raw.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      clean.push(trimmed);
    }
  }
  return clean;
}

function mapRow(row: RawContactRow): ContactRecord {
  let parsedTags: string[] = [];
  try {
    const raw = JSON.parse(row.tags) as unknown;
    if (Array.isArray(raw)) {
      parsedTags = raw.filter((item): item is string => typeof item === 'string');
    }
  } catch {
    parsedTags = [];
  }

  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    tags: parsedTags,
    optedOut: row.opted_out === 1 || row.suppressed === 1,
    suppressed: row.suppressed === 1,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const CONTACT_SELECT = `
  SELECT
    c.id,
    c.name,
    c.phone,
    c.tags,
    c.opted_out,
    CASE WHEN s.phone IS NOT NULL THEN 1 ELSE 0 END AS suppressed,
    c.source,
    c.created_at,
    c.updated_at
  FROM contacts c
  LEFT JOIN suppression s ON s.phone = c.phone
`;

export function isPhoneSuppressed(db: DatabaseSync, phone: string): boolean {
  const row = db.prepare('SELECT 1 AS found FROM suppression WHERE phone = ?').get(phone) as
    | { found: number }
    | undefined;
  return Boolean(row);
}

export function getContactById(db: DatabaseSync, id: number): ContactRecord | null {
  const row = db.prepare(`${CONTACT_SELECT} WHERE c.id = ?`).get(id) as RawContactRow | undefined;
  return row ? mapRow(row) : null;
}

export function getContactByPhone(db: DatabaseSync, phone: string): ContactRecord | null {
  const row = db.prepare(`${CONTACT_SELECT} WHERE c.phone = ?`).get(phone) as
    | RawContactRow
    | undefined;
  return row ? mapRow(row) : null;
}

export function listContacts(
  db: DatabaseSync,
  filter: ListContactsFilter = {},
): PaginatedContacts {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filter.search && filter.search.trim().length > 0) {
    const term = `%${filter.search.trim()}%`;
    conditions.push('(c.name LIKE ? OR c.phone LIKE ?)');
    params.push(term, term);
  }

  if (filter.tag && filter.tag.trim().length > 0) {
    conditions.push('EXISTS (SELECT 1 FROM json_each(c.tags) WHERE json_each.value = ?)');
    params.push(filter.tag.trim());
  }

  if (filter.optedOut !== undefined) {
    if (filter.optedOut) {
      conditions.push('(c.opted_out = 1 OR s.phone IS NOT NULL)');
    } else {
      conditions.push('(c.opted_out = 0 AND s.phone IS NULL)');
    }
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS total FROM contacts c LEFT JOIN suppression s ON s.phone = c.phone ${whereClause}`,
    )
    .get(...params) as { total: number };

  const rows = db
    .prepare(`${CONTACT_SELECT} ${whereClause} ORDER BY c.id DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, offset) as unknown as RawContactRow[];

  return {
    items: rows.map(mapRow),
    total: Number(countRow.total),
    page,
    pageSize,
  };
}

export function listAllTags(db: DatabaseSync): string[] {
  const rows = db
    .prepare('SELECT DISTINCT j.value AS tag FROM contacts, json_each(contacts.tags) AS j ORDER BY j.value ASC')
    .all() as Array<{ tag: string }>;
  return rows.map((row) => row.tag);
}

export function findExistingAndSuppressedPhones(
  db: DatabaseSync,
  phones: string[],
): { existing: Set<string>; suppressed: Set<string> } {
  const unique = [...new Set(phones)];
  const existing = new Set<string>();
  const suppressed = new Set<string>();

  if (unique.length === 0) {
    return { existing, suppressed };
  }

  // Batch queries in chunks of 500 to stay well below SQLite's parameter limit
  const chunkSize = 500;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');

    const existingRows = db
      .prepare(`SELECT phone FROM contacts WHERE phone IN (${placeholders})`)
      .all(...chunk) as Array<{ phone: string }>;
    for (const row of existingRows) {
      existing.add(row.phone);
    }

    const suppressedRows = db
      .prepare(`SELECT phone FROM suppression WHERE phone IN (${placeholders})`)
      .all(...chunk) as Array<{ phone: string }>;
    for (const row of suppressedRows) {
      suppressed.add(row.phone);
    }
  }

  return { existing, suppressed };
}

export function createContact(db: DatabaseSync, input: CreateContactInput): ContactRecord {
  const tags = normalizeTags(input.tags);
  const source = input.source?.trim() || 'manual';

  return withTransaction(db, () => {
    const existing = db
      .prepare('SELECT id FROM contacts WHERE phone = ?')
      .get(input.phone) as { id: number } | undefined;
    if (existing) {
      throw new DuplicatePhoneError(input.phone);
    }

    const alreadySuppressed = isPhoneSuppressed(db, input.phone);
    const optedOut = alreadySuppressed || Boolean(input.optedOut);

    if (optedOut && !alreadySuppressed) {
      db.prepare('INSERT INTO suppression (phone, reason) VALUES (?, ?) ON CONFLICT(phone) DO NOTHING').run(
        input.phone,
        'manual_opt_out',
      );
    }

    const info = db
      .prepare(
        `INSERT INTO contacts (name, phone, tags, opted_out, source)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.name.trim(), input.phone, JSON.stringify(tags), optedOut ? 1 : 0, source);

    return getContactById(db, Number(info.lastInsertRowid))!;
  });
}

export function updateContact(
  db: DatabaseSync,
  id: number,
  patch: UpdateContactInput,
): ContactRecord {
  return withTransaction(db, () => {
    const current = getContactById(db, id);
    if (!current) {
      throw new ContactNotFoundError(id);
    }

    const nextPhone = patch.phone ?? current.phone;
    if (nextPhone !== current.phone) {
      const collision = db
        .prepare('SELECT id FROM contacts WHERE phone = ? AND id != ?')
        .get(nextPhone, id) as { id: number } | undefined;
      if (collision) {
        throw new DuplicatePhoneError(nextPhone);
      }
    }

    const targetSuppressed = isPhoneSuppressed(db, nextPhone);

    // Normal contact editing must not silently resubscribe an opted-out or suppressed contact
    if (patch.optedOut === false && (current.optedOut || current.suppressed || targetSuppressed)) {
      throw new ResubscriptionRequiredError();
    }

    let nextOptedOut = current.optedOut;
    if (patch.optedOut === true) {
      nextOptedOut = true;
      db.prepare('INSERT INTO suppression (phone, reason) VALUES (?, ?) ON CONFLICT(phone) DO NOTHING').run(
        nextPhone,
        'manual_opt_out',
      );
    } else if (targetSuppressed) {
      nextOptedOut = true;
    }

    const nextName = patch.name !== undefined ? patch.name.trim() : current.name;
    const nextTags = patch.tags !== undefined ? normalizeTags(patch.tags) : current.tags;

    db.prepare(
      `UPDATE contacts
       SET name = ?, phone = ?, tags = ?, opted_out = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(nextName, nextPhone, JSON.stringify(nextTags), nextOptedOut ? 1 : 0, id);

    return getContactById(db, id)!;
  });
}

export function resubscribeContact(
  db: DatabaseSync,
  id: number,
  reason: string,
): ContactRecord {
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Resubscription reason is required');
  }

  return withTransaction(db, () => {
    const current = getContactById(db, id);
    if (!current) {
      throw new ContactNotFoundError(id);
    }

    db.prepare('DELETE FROM suppression WHERE phone = ?').run(current.phone);
    db.prepare(
      `UPDATE contacts SET opted_out = 0, updated_at = datetime('now') WHERE id = ?`,
    ).run(id);
    db.prepare('INSERT INTO resubscription_audit (phone, reason) VALUES (?, ?)').run(
      current.phone,
      cleanReason,
    );

    return getContactById(db, id)!;
  });
}

export function deleteContact(db: DatabaseSync, id: number): boolean {
  // Deletes only from contacts; suppression table remains untouched
  const result = db.prepare('DELETE FROM contacts WHERE id = ?').run(id);
  return result.changes > 0;
}

export function bulkInsertContacts(
  db: DatabaseSync,
  rows: BulkImportContactRow[],
  source: string,
): BulkImportResult {
  return withTransaction(db, () => {
    const phones = rows.map((row) => row.phone);
    const { existing, suppressed } = findExistingAndSuppressedPhones(db, phones);

    const insertStmt = db.prepare(
      `INSERT OR IGNORE INTO contacts (name, phone, tags, opted_out, source)
       VALUES (?, ?, ?, ?, ?)`,
    );

    let inserted = 0;
    let insertedSuppressed = 0;
    let skippedExisting = 0;

    for (const row of rows) {
      if (existing.has(row.phone)) {
        skippedExisting += 1;
        continue;
      }

      const isSuppressed = suppressed.has(row.phone);
      const info = insertStmt.run(
        row.name.trim(),
        row.phone,
        JSON.stringify(normalizeTags(row.tags)),
        isSuppressed ? 1 : 0,
        source,
      );

      if (info.changes > 0) {
        inserted += 1;
        if (isSuppressed) {
          insertedSuppressed += 1;
        }
        existing.add(row.phone);
      } else {
        skippedExisting += 1;
      }
    }

    return { inserted, insertedSuppressed, skippedExisting };
  });
}
