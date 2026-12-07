import { readSheet } from 'read-excel-file/node';
import { AppError } from '../middleware/errorHandler.js';

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMPORT_ROWS = 20_000;
export const MAX_IMPORT_COLUMNS = 50;

export type SupportedSpreadsheetType = 'csv' | 'xlsx';

export interface ParsedSpreadsheet {
  fileType: SupportedSpreadsheetType;
  headers: string[];
  rows: unknown[][];
}

function isZipMagic(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  );
}

/**
 * Minimal RFC-4180 CSV parser supporting UTF-8 BOM, Devanagari/Unicode, quoted fields, and CRLF/LF.
 */
export function parseCsvText(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  // Filter completely blank trailing rows
  return rows.filter((r) => r.some((v) => v.trim().length > 0));
}

export function detectSpreadsheetType(fileName: string, buffer: Buffer): SupportedSpreadsheetType {
  const lower = fileName.toLowerCase();
  if (buffer.length === 0) {
    throw new AppError(400, 'EMPTY_FILE', 'Uploaded file is empty');
  }
  if (buffer.length > MAX_IMPORT_FILE_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'File exceeds the 10 MB maximum limit');
  }

  if (lower.endsWith('.xlsx')) {
    if (!isZipMagic(buffer)) {
      throw new AppError(400, 'INVALID_FILE_FORMAT', 'Invalid XLSX file signature');
    }
    return 'xlsx';
  }

  if (lower.endsWith('.csv')) {
    if (isZipMagic(buffer) || buffer.includes(0x00)) {
      throw new AppError(400, 'INVALID_FILE_FORMAT', 'File content is not valid UTF-8 CSV');
    }
    return 'csv';
  }

  throw new AppError(
    400,
    'UNSUPPORTED_FILE_TYPE',
    'Only .csv and .xlsx files are supported',
  );
}

export async function parseSpreadsheetBuffer(
  fileName: string,
  buffer: Buffer,
): Promise<ParsedSpreadsheet> {
  const fileType = detectSpreadsheetType(fileName, buffer);

  let rawRows: unknown[][];
  if (fileType === 'csv') {
    rawRows = parseCsvText(buffer.toString('utf8'));
  } else {
    try {
      rawRows = (await readSheet(buffer)) as unknown[][];
    } catch {
      throw new AppError(400, 'INVALID_SPREADSHEET', 'Unable to read XLSX spreadsheet');
    }
  }

  const nonEmptyRows = rawRows.filter((row) =>
    row.some((cell) => cell !== null && cell !== undefined && String(cell).trim().length > 0),
  );

  if (nonEmptyRows.length === 0) {
    throw new AppError(400, 'EMPTY_SPREADSHEET', 'Spreadsheet contains no data rows');
  }

  if (nonEmptyRows.length - 1 > MAX_IMPORT_ROWS) {
    throw new AppError(
      400,
      'ROW_LIMIT_EXCEEDED',
      `Spreadsheet exceeds maximum allowed ${MAX_IMPORT_ROWS} data rows`,
    );
  }

  const headerRow = nonEmptyRows[0]!;
  if (headerRow.length > MAX_IMPORT_COLUMNS) {
    throw new AppError(
      400,
      'COLUMN_LIMIT_EXCEEDED',
      `Spreadsheet exceeds maximum allowed ${MAX_IMPORT_COLUMNS} columns`,
    );
  }

  const headers = headerRow.map((cell, idx) => {
    const label = cell === null || cell === undefined ? '' : String(cell).trim();
    return label || `Column ${idx + 1}`;
  });

  return {
    fileType,
    headers,
    rows: nonEmptyRows.slice(1),
  };
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) while keeping text intact.
 */
export function sanitizeCsvCell(value: string): string {
  const str = String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildSafeCsv(headers: string[], rows: string[][]): string {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}
