import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  bulkInsertContacts,
  findExistingAndSuppressedPhones,
  type BulkImportContactRow,
} from '@eassyupaay/database';
import type {
  ImportColumnMapping,
  ImportConfirmResponse,
  ImportRowIssue,
  ImportValidationReport,
} from '@eassyupaay/shared';
import { AppError } from '../middleware/errorHandler.js';
import { cellValueToPhoneString, normalizePhoneNumber } from '../utils/phone.js';
import { buildSafeCsv, parseSpreadsheetBuffer } from '../utils/spreadsheet.js';

const PREVIEW_TTL_MS = 15 * 60 * 1000;
const MAX_CACHED_PREVIEWS = 20;

interface CachedImportPreview {
  token: string;
  expiresAtMs: number;
  consumed: boolean;
  source: 'csv_import' | 'xlsx_import';
  validRows: BulkImportContactRow[];
  issues: ImportRowIssue[];
}

const NAME_HEADER_ALIASES = new Set([
  'name',
  'customer name',
  'full name',
  'contact name',
  'customer',
]);

const PHONE_HEADER_ALIASES = new Set([
  'phone',
  'mobile',
  'number',
  'whatsapp',
  'whatsapp number',
  'mobile number',
  'phone number',
  'contact',
]);

const TAGS_HEADER_ALIASES = new Set(['tags', 'tag', 'group', 'labels', 'label']);

function detectColumn(headers: string[], aliases: Set<string>): string | null {
  for (const header of headers) {
    if (aliases.has(header.trim().toLowerCase())) {
      return header;
    }
  }
  return null;
}

function parseTagsCell(value: unknown): string[] {
  if (value === null || value === undefined) {
    return [];
  }
  return String(value)
    .split(/[,;|]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

export class ContactsImportService {
  private readonly previews = new Map<string, CachedImportPreview>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  private purgeExpired(): void {
    const current = this.now();
    for (const [token, entry] of this.previews.entries()) {
      if (entry.expiresAtMs <= current) {
        this.previews.delete(token);
      }
    }
  }

  private storePreview(entry: CachedImportPreview): void {
    this.purgeExpired();
    while (this.previews.size >= MAX_CACHED_PREVIEWS) {
      const oldestKey = this.previews.keys().next().value;
      if (!oldestKey) break;
      this.previews.delete(oldestKey);
    }
    this.previews.set(entry.token, entry);
  }

  async createPreview(
    db: DatabaseSync,
    fileName: string,
    buffer: Buffer,
    manualMapping: ImportColumnMapping = {},
  ): Promise<ImportValidationReport> {
    const parsed = await parseSpreadsheetBuffer(fileName, buffer);
    const headerSet = new Set(parsed.headers);

    const resolveMapped = (explicit: string | undefined, aliases: Set<string>): string | null => {
      if (explicit) {
        if (!headerSet.has(explicit)) {
          throw new AppError(400, 'INVALID_COLUMN_MAPPING', `Column "${explicit}" does not exist in file`);
        }
        return explicit;
      }
      return detectColumn(parsed.headers, aliases);
    };

    const nameColumn = resolveMapped(manualMapping.nameColumn, NAME_HEADER_ALIASES);
    const phoneColumn = resolveMapped(manualMapping.phoneColumn, PHONE_HEADER_ALIASES);
    const tagsColumn = resolveMapped(manualMapping.tagsColumn, TAGS_HEADER_ALIASES);

    const token = randomBytes(24).toString('base64url');
    const expiresAtMs = this.now() + PREVIEW_TTL_MS;
    const expiresAt = new Date(expiresAtMs).toISOString();

    if (!nameColumn || !phoneColumn) {
      return {
        importToken: token,
        expiresAt,
        fileName,
        fileType: parsed.fileType,
        detectedColumns: parsed.headers,
        mapping: { nameColumn, phoneColumn, tagsColumn },
        needsManualMapping: true,
        summary: {
          totalRows: parsed.rows.length,
          validContacts: 0,
          invalidPhoneNumbers: 0,
          duplicateInFile: 0,
          alreadyInDatabase: 0,
          suppressedNumbers: 0,
          missingNames: 0,
          rowsRequiringCorrection: 0,
        },
        issues: [],
      };
    }

    const nameIdx = parsed.headers.indexOf(nameColumn);
    const phoneIdx = parsed.headers.indexOf(phoneColumn);
    const tagsIdx = tagsColumn ? parsed.headers.indexOf(tagsColumn) : -1;

    interface StagedRow {
      rowNumber: number;
      rawName: string;
      rawPhone: string;
      tags: string[];
      e164: string | null;
      preliminaryIssue: 'missing_name' | 'invalid_phone' | 'duplicate_in_file' | null;
      reason: string;
    }

    const seenInFile = new Set<string>();
    const candidatePhones: string[] = [];
    const staged: StagedRow[] = [];

    for (let i = 0; i < parsed.rows.length; i += 1) {
      const row = parsed.rows[i]!;
      const rowNumber = i + 2; // 1-based spreadsheet row including header
      const rawName = row[nameIdx] === null || row[nameIdx] === undefined ? '' : String(row[nameIdx]).trim();
      const rawPhone = cellValueToPhoneString(row[phoneIdx]);
      const tags = tagsIdx >= 0 ? parseTagsCell(row[tagsIdx]) : [];

      if (!rawName) {
        staged.push({
          rowNumber,
          rawName,
          rawPhone,
          tags,
          e164: null,
          preliminaryIssue: 'missing_name',
          reason: 'Contact name is missing',
        });
        continue;
      }

      const norm = normalizePhoneNumber(row[phoneIdx]);
      if (!norm.ok) {
        staged.push({
          rowNumber,
          rawName,
          rawPhone,
          tags,
          e164: null,
          preliminaryIssue: 'invalid_phone',
          reason: norm.reason,
        });
        continue;
      }

      if (seenInFile.has(norm.e164)) {
        staged.push({
          rowNumber,
          rawName,
          rawPhone,
          tags,
          e164: norm.e164,
          preliminaryIssue: 'duplicate_in_file',
          reason: `Duplicate phone ${norm.e164} within uploaded file`,
        });
        continue;
      }

      seenInFile.add(norm.e164);
      candidatePhones.push(norm.e164);
      staged.push({
        rowNumber,
        rawName,
        rawPhone,
        tags,
        e164: norm.e164,
        preliminaryIssue: null,
        reason: 'Valid',
      });
    }

    const { existing, suppressed } = findExistingAndSuppressedPhones(db, candidatePhones);

    const validRows: BulkImportContactRow[] = [];
    const issues: ImportRowIssue[] = [];

    let validContacts = 0;
    let invalidPhoneNumbers = 0;
    let duplicateInFile = 0;
    let alreadyInDatabase = 0;
    let suppressedNumbers = 0;
    let missingNames = 0;

    for (const item of staged) {
      if (item.preliminaryIssue === 'missing_name') {
        missingNames += 1;
        issues.push({
          rowNumber: item.rowNumber,
          rawName: item.rawName,
          rawPhone: item.rawPhone,
          normalizedPhone: null,
          classification: 'missing_name',
          reason: item.reason,
        });
        continue;
      }

      if (item.preliminaryIssue === 'invalid_phone') {
        invalidPhoneNumbers += 1;
        issues.push({
          rowNumber: item.rowNumber,
          rawName: item.rawName,
          rawPhone: item.rawPhone,
          normalizedPhone: null,
          classification: 'invalid_phone',
          reason: item.reason,
        });
        continue;
      }

      if (item.preliminaryIssue === 'duplicate_in_file') {
        duplicateInFile += 1;
        issues.push({
          rowNumber: item.rowNumber,
          rawName: item.rawName,
          rawPhone: item.rawPhone,
          normalizedPhone: item.e164,
          classification: 'duplicate_in_file',
          reason: item.reason,
        });
        continue;
      }

      const phone = item.e164!;
      const isSuppressed = suppressed.has(phone);
      if (isSuppressed) {
        suppressedNumbers += 1;
      }

      if (existing.has(phone)) {
        alreadyInDatabase += 1;
        issues.push({
          rowNumber: item.rowNumber,
          rawName: item.rawName,
          rawPhone: item.rawPhone,
          normalizedPhone: phone,
          classification: 'already_in_db',
          reason: isSuppressed
            ? 'Already exists in database (and is on suppression list)'
            : 'Already exists in database; existing contact will not be overwritten',
        });
        continue;
      }

      validContacts += 1;
      validRows.push({
        name: item.rawName,
        phone,
        tags: item.tags,
      });

      if (isSuppressed) {
        issues.push({
          rowNumber: item.rowNumber,
          rawName: item.rawName,
          rawPhone: item.rawPhone,
          normalizedPhone: phone,
          classification: 'valid_suppressed',
          reason: 'On suppression list; will be imported as opted out',
        });
      }
    }

    const source = parsed.fileType === 'csv' ? 'csv_import' : 'xlsx_import';
    this.storePreview({
      token,
      expiresAtMs,
      consumed: false,
      source,
      validRows,
      issues,
    });

    return {
      importToken: token,
      expiresAt,
      fileName,
      fileType: parsed.fileType,
      detectedColumns: parsed.headers,
      mapping: { nameColumn, phoneColumn, tagsColumn },
      needsManualMapping: false,
      summary: {
        totalRows: parsed.rows.length,
        validContacts,
        invalidPhoneNumbers,
        duplicateInFile,
        alreadyInDatabase,
        suppressedNumbers,
        missingNames,
        rowsRequiringCorrection: missingNames + invalidPhoneNumbers + duplicateInFile,
      },
      issues,
    };
  }

  confirmImport(db: DatabaseSync, token: string): ImportConfirmResponse {
    this.purgeExpired();
    const entry = this.previews.get(token);

    if (!entry) {
      throw new AppError(404, 'IMPORT_TOKEN_INVALID', 'Import preview expired or not found');
    }

    if (entry.consumed) {
      throw new AppError(409, 'IMPORT_ALREADY_CONFIRMED', 'This import preview has already been confirmed');
    }

    // Revalidates DB duplicates and suppression inside an explicit SQLite transaction
    const result = bulkInsertContacts(db, entry.validRows, entry.source);
    entry.consumed = true;

    return {
      inserted: result.inserted,
      insertedSuppressed: result.insertedSuppressed,
      skippedExisting: result.skippedExisting,
      totalProcessed: entry.validRows.length,
    };
  }

  getValidationReportCsv(token: string): string {
    this.purgeExpired();
    const entry = this.previews.get(token);
    if (!entry) {
      throw new AppError(404, 'IMPORT_TOKEN_INVALID', 'Import preview expired or not found');
    }

    return buildSafeCsv(
      ['Row', 'Name', 'Raw Phone', 'Normalized Phone', 'Classification', 'Reason'],
      entry.issues.map((issue) => [
        String(issue.rowNumber),
        issue.rawName,
        issue.rawPhone,
        issue.normalizedPhone ?? '',
        issue.classification,
        issue.reason,
      ]),
    );
  }
}
