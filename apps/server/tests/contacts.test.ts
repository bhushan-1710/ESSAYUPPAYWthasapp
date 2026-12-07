import type { AddressInfo } from 'node:net';
import {
  createContact,
  deleteContact,
  isPhoneSuppressed,
  listContacts,
  openDatabase,
  runMigrations,
} from '@eassyupaay/database';
import { afterEach, describe, expect, it } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { ContactsImportService } from '../src/services/contactsImportService.js';
import { createLogger } from '../src/utils/logger.js';
import { normalizePhoneNumber } from '../src/utils/phone.js';
import {
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
} from '../src/utils/spreadsheet.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

function startTestServer(nowFn: () => number = () => Date.now()) {
  const db = openDatabase(':memory:');
  runMigrations(db);
  const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' });
  const logger = createLogger('error');
  const importService = new ContactsImportService(nowFn);
  const app = createApp({ db, env, logger, importService });

  return new Promise<{ baseUrl: string; db: typeof db }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      cleanups.push(
        () =>
          new Promise<void>((res, rej) => {
            server.close((err) => {
              try {
                db.close();
              } catch {
                // ignore
              }
              if (err) rej(err);
              else res();
            });
          }),
      );
      resolve({ baseUrl: `http://127.0.0.1:${address.port}`, db });
    });
  });
}

function makeFileForm(fileName: string, content: Buffer | string, extraFields: Record<string, string> = {}) {
  const form = new FormData();
  const bytes = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
  form.append('file', new Blob([new Uint8Array(bytes)]), fileName);
  for (const [k, v] of Object.entries(extraFields)) {
    form.append(k, v);
  }
  return form;
}

describe('Phone Normalization', () => {
  it('normalizes 10-digit Indian, + international, 00 international, and numeric Excel cells', () => {
    expect(normalizePhoneNumber('9876543210')).toEqual({ ok: true, e164: '+919876543210' });
    expect(normalizePhoneNumber(9876543210)).toEqual({ ok: true, e164: '+919876543210' });
    expect(normalizePhoneNumber('9.87654321e+9')).toEqual({ ok: true, e164: '+919876543210' });
    expect(normalizePhoneNumber('+1 415 555 2671')).toEqual({ ok: true, e164: '+14155552671' });
    expect(normalizePhoneNumber('00447911123456')).toEqual({ ok: true, e164: '+447911123456' });
  });

  it('flags ambiguous non-10-digit numbers without + and invalid numbers', () => {
    expect(normalizePhoneNumber('14155552671').ok).toBe(false);
    expect(normalizePhoneNumber('12345').ok).toBe(false);
    expect(normalizePhoneNumber('not-a-phone').ok).toBe(false);
  });
});

describe('Contacts CRUD API & Suppression', () => {
  it('handles create, search, filter, pagination, edit, resubscribe, and delete', async () => {
    const { baseUrl } = await startTestServer();

    const createRes = await fetch(`${baseUrl}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'राहुल देशमुख',
        phone: '9876543210',
        tags: ['pune', 'vip'],
        optedOut: true,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: number; phone: string; optedOut: boolean };
    expect(created.phone).toBe('+919876543210');
    expect(created.optedOut).toBe(true);

    // Invalid phone rejected
    const badRes = await fetch(`${baseUrl}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bad', phone: '12345' }),
    });
    expect(badRes.status).toBe(400);

    // Normal PATCH cannot clear opt-out
    const patchOptOut = await fetch(`${baseUrl}/api/contacts/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optedOut: false }),
    });
    expect(patchOptOut.status).toBe(409);

    // Explicit resubscribe works
    const resubRes = await fetch(`${baseUrl}/api/contacts/${created.id}/resubscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmed: true, reason: 'Customer opted back in' }),
    });
    expect(resubRes.status).toBe(200);
    expect(((await resubRes.json()) as { optedOut: boolean }).optedOut).toBe(false);

    // Search & pagination
    const listRes = await fetch(`${baseUrl}/api/contacts?search=राहुल&page=1&pageSize=10`);
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { total: number; items: Array<{ id: number }> };
    expect(listJson.total).toBe(1);

    // Delete
    const delRes = await fetch(`${baseUrl}/api/contacts/${created.id}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
  });
});

describe('Contacts CSV/XLSX Import Workflow', () => {
  it('previews CSV with UTF-8 BOM + Hindi/Marathi, confirms once, and protects CSV report from formula injection', async () => {
    const { baseUrl, db } = await startTestServer();

    // Seed existing contact and suppressed-deleted contact
    createContact(db, { name: 'Existing User', phone: '+919822222222' });
    const oldSuppressed = createContact(db, {
      name: 'Opted Out User',
      phone: '+919833333333',
      optedOut: true,
    });
    deleteContact(db, oldSuppressed.id);
    expect(isPhoneSuppressed(db, '+919833333333')).toBe(true);

    const csv =
      '\uFEFFName,Mobile,Tags\r\n' +
      'राजेश पाटील,9876543210,"vip,pune"\r\n' +
      'अनीता शर्मा,+14155552671,usa\r\n' +
      'Duplicate One,9876543210,dup\r\n' +
      ',9844444444,missing\r\n' +
      '=CMD(),-bad,bad\r\n' +
      'Existing In DB,9822222222,old\r\n' +
      'Suppressed Return,9833333333,sup\r\n';

    const previewRes = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('customers.csv', csv),
    });
    expect(previewRes.status).toBe(200);
    const report = (await previewRes.json()) as {
      importToken: string;
      summary: Record<string, number>;
    };

    expect(report.summary).toEqual({
      totalRows: 7,
      validContacts: 3, // Rajesh, Anita, Suppressed Return
      invalidPhoneNumbers: 1,
      duplicateInFile: 1,
      alreadyInDatabase: 1,
      suppressedNumbers: 1,
      missingNames: 1,
      rowsRequiringCorrection: 3,
    });

    // Preview must NOT write to DB yet
    const countBefore = db.prepare('SELECT COUNT(*) AS c FROM contacts').get() as { c: number };
    expect(countBefore.c).toBe(1);

    // Download CSV report & check UTF-8 BOM + formula injection neutralization
    const csvRes = await fetch(`${baseUrl}/api/contacts/import/${report.importToken}/report.csv`);
    expect(csvRes.status).toBe(200);
    const csvBytes = Buffer.from(await csvRes.arrayBuffer());
    expect(csvBytes.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    const csvText = csvBytes.toString('utf8');
    expect(csvText).toContain("'=CMD()");
    expect(csvText).toContain("'+919876543210");

    // Confirm import
    const confirmRes = await fetch(`${baseUrl}/api/contacts/import/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ importToken: report.importToken }),
    });
    expect(confirmRes.status).toBe(200);
    expect(await confirmRes.json()).toEqual({
      inserted: 3,
      insertedSuppressed: 1,
      skippedExisting: 0,
      totalProcessed: 3,
    });

    // Repeated confirmation must be rejected
    const secondConfirm = await fetch(`${baseUrl}/api/contacts/import/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ importToken: report.importToken }),
    });
    expect(secondConfirm.status).toBe(409);
  });

  it('parses real XLSX buffers with numeric phone cells and handles manual mapping', async () => {
    const { baseUrl } = await startTestServer();

    const xlsxResult = await writeXlsxFile([
      [{ value: 'Person' }, { value: 'Cell' }],
      [{ value: 'महेश कुलकर्णी' }, { value: 9876500001 }],
      [{ value: 'Priya Nair' }, { value: '00447911123456' }],
    ]);
    const xlsxBuffer = await xlsxResult.toBuffer();

    // Unrecognized headers trigger manual mapping
    const firstPreview = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('sheet.xlsx', xlsxBuffer),
    });
    expect(firstPreview.status).toBe(200);
    const firstJson = (await firstPreview.json()) as { needsManualMapping: boolean };
    expect(firstJson.needsManualMapping).toBe(true);

    // Re-preview with explicit column mapping
    const mappedPreview = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('sheet.xlsx', xlsxBuffer, { nameColumn: 'Person', phoneColumn: 'Cell' }),
    });
    expect(mappedPreview.status).toBe(200);
    const mappedJson = (await mappedPreview.json()) as {
      importToken: string;
      needsManualMapping: boolean;
      summary: { validContacts: number };
    };
    expect(mappedJson.needsManualMapping).toBe(false);
    expect(mappedJson.summary.validContacts).toBe(2);

    const confirmRes = await fetch(`${baseUrl}/api/contacts/import/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ importToken: mappedJson.importToken }),
    });
    expect(confirmRes.status).toBe(200);
    expect((await confirmRes.json()).inserted).toBe(2);
  });

  it('handles expired preview tokens, DB changes between preview and confirm, and invalid/oversized uploads', async () => {
    let clock = 1_700_000_000_000;
    const { baseUrl, db } = await startTestServer(() => clock);

    // 1. Expired token
    const previewRes = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('a.csv', 'Name,Phone\nAsha,9876500002\n'),
    });
    const { importToken } = (await previewRes.json()) as { importToken: string };
    clock += 16 * 60 * 1000; // Advance 16 minutes
    const expiredConfirm = await fetch(`${baseUrl}/api/contacts/import/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ importToken }),
    });
    expect(expiredConfirm.status).toBe(404);

    // 2. Changes between preview and confirm (new DB contact + newly suppressed number)
    const p2 = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('b.csv', 'Name,Phone\nKiran,9876500003\nNeha,9876500004\nRohan,9876500005\n'),
    });
    const r2 = (await p2.json()) as { importToken: string; summary: { suppressedNumbers: number } };
    expect(r2.summary.suppressedNumbers).toBe(0);

    // Someone inserts Kiran, and Rohan opts out (suppressed & deleted) before confirmation
    createContact(db, { name: 'Kiran Added Later', phone: '+919876500003' });
    const rohanSuppressed = createContact(db, {
      name: 'Rohan Opted Out',
      phone: '+919876500005',
      optedOut: true,
    });
    deleteContact(db, rohanSuppressed.id);

    const c2 = await fetch(`${baseUrl}/api/contacts/import/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ importToken: r2.importToken }),
    });
    expect(c2.status).toBe(200);
    expect(await c2.json()).toEqual({
      inserted: 2,
      insertedSuppressed: 1,
      skippedExisting: 1,
      totalProcessed: 3,
    });
    const rohanAfter = listContacts(db, { search: '9876500005' }).items[0]!;
    expect(rohanAfter.optedOut).toBe(true);
    expect(rohanAfter.suppressed).toBe(true);

    // 3. Invalid file format (.xlsx without ZIP magic, binary .csv, unsupported extension)
    const fakeXlsx = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('fake.xlsx', 'not a zip'),
    });
    expect(fakeXlsx.status).toBe(400);

    const binaryCsv = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('bad.csv', Buffer.from([0x4e, 0x00, 0x61])),
    });
    expect(binaryCsv.status).toBe(400);

    const badExt = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('notes.txt', 'hello'),
    });
    expect(badExt.status).toBe(400);

    // 4. Oversized file (> 10 MB), row limit (> 20,000), and column limit (> 50)
    const oversized = Buffer.alloc(MAX_IMPORT_FILE_BYTES + 1024, 0x61);
    const bigRes = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('big.csv', oversized),
    });
    expect(bigRes.status).toBe(413);

    const manyRowsCsv = 'Name,Phone\n' + 'A,9876500009\n'.repeat(MAX_IMPORT_ROWS + 1);
    const rowLimitRes = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('many-rows.csv', manyRowsCsv),
    });
    expect(rowLimitRes.status).toBe(400);

    const manyColsHeader = Array.from({ length: MAX_IMPORT_COLUMNS + 1 }, (_, i) => `C${i}`).join(',');
    const manyColsCsv = `${manyColsHeader}\n${Array(MAX_IMPORT_COLUMNS + 1).fill('x').join(',')}\n`;
    const colLimitRes = await fetch(`${baseUrl}/api/contacts/import/preview`, {
      method: 'POST',
      body: makeFileForm('many-cols.csv', manyColsCsv),
    });
    expect(colLimitRes.status).toBe(400);
  });
});
