import type { DatabaseSync } from 'node:sqlite';
import {
  ContactNotFoundError,
  createContact,
  deleteContact,
  DuplicatePhoneError,
  listAllTags,
  listContacts,
  ResubscriptionRequiredError,
  resubscribeContact,
  updateContact,
} from '@eassyupaay/database';
import {
  ContactListQuerySchema,
  CreateContactSchema,
  ImportColumnMappingSchema,
  ImportConfirmRequestSchema,
  ResubscribeContactSchema,
  UpdateContactSchema,
} from '@eassyupaay/shared';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer, { MulterError } from 'multer';
import { AppError } from '../middleware/errorHandler.js';
import { ContactsImportService } from '../services/contactsImportService.js';
import { normalizePhoneNumber } from '../utils/phone.js';
import { MAX_IMPORT_FILE_BYTES } from '../utils/spreadsheet.js';

function parseIdParam(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const id = Number(value);
  if (!value || !Number.isInteger(id) || id <= 0) {
    throw new AppError(400, 'INVALID_ID', 'Invalid contact ID');
  }
  return id;
}

function parseOrThrow<T>(
  schema: { safeParse: (data: unknown) => { success: true; data: T } | { success: false; error: { flatten: () => unknown } } },
  data: unknown,
): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request payload', result.error.flatten());
  }
  return result.data;
}

function mapRepoError(err: unknown): never {
  if (err instanceof ContactNotFoundError) {
    throw new AppError(404, 'NOT_FOUND', err.message);
  }
  if (err instanceof DuplicatePhoneError) {
    throw new AppError(409, 'DUPLICATE_PHONE', err.message);
  }
  if (err instanceof ResubscriptionRequiredError) {
    throw new AppError(409, 'RESUBSCRIPTION_REQUIRED', err.message);
  }
  throw err;
}

export function createContactsRouter(
  db: DatabaseSync,
  importService: ContactsImportService = new ContactsImportService(),
): Router {
  const router = Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMPORT_FILE_BYTES, files: 1 },
  });

  const handleUpload = (req: Request, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err instanceof MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          next(new AppError(413, 'FILE_TOO_LARGE', 'File exceeds the 10 MB maximum limit'));
          return;
        }
        next(new AppError(400, 'UPLOAD_ERROR', err.message));
        return;
      }
      if (err) {
        next(err);
        return;
      }
      next();
    });
  };

  router.get('/', (req, res) => {
    const query = parseOrThrow(ContactListQuerySchema, req.query);
    const optedOutFilter =
      query.optedOut === 'opted_out' ? true : query.optedOut === 'active' ? false : undefined;

    const result = listContacts(db, {
      search: query.search,
      tag: query.tag,
      optedOut: optedOutFilter,
      page: query.page,
      pageSize: query.pageSize,
    });
    res.json(result);
  });

  router.get('/tags', (_req, res) => {
    res.json({ tags: listAllTags(db) });
  });

  router.post('/', (req, res) => {
    const body = parseOrThrow(CreateContactSchema, req.body);
    const normalized = normalizePhoneNumber(body.phone);
    if (!normalized.ok) {
      throw new AppError(400, 'INVALID_PHONE', normalized.reason);
    }

    try {
      const created = createContact(db, {
        name: body.name,
        phone: normalized.e164,
        tags: body.tags,
        optedOut: body.optedOut,
        source: 'manual',
      });
      res.status(201).json(created);
    } catch (err) {
      mapRepoError(err);
    }
  });

  router.patch('/:id', (req, res) => {
    const id = parseIdParam(req.params.id);
    const body = parseOrThrow(UpdateContactSchema, req.body);

    let normalizedPhone: string | undefined;
    if (body.phone !== undefined) {
      const normalized = normalizePhoneNumber(body.phone);
      if (!normalized.ok) {
        throw new AppError(400, 'INVALID_PHONE', normalized.reason);
      }
      normalizedPhone = normalized.e164;
    }

    try {
      const updated = updateContact(db, id, {
        name: body.name,
        phone: normalizedPhone,
        tags: body.tags,
        optedOut: body.optedOut,
      });
      res.json(updated);
    } catch (err) {
      mapRepoError(err);
    }
  });

  router.post('/:id/resubscribe', (req, res) => {
    const id = parseIdParam(req.params.id);
    const body = parseOrThrow(ResubscribeContactSchema, req.body);

    try {
      const updated = resubscribeContact(db, id, body.reason);
      res.json(updated);
    } catch (err) {
      mapRepoError(err);
    }
  });

  router.delete('/:id', (req, res) => {
    const id = parseIdParam(req.params.id);
    const deleted = deleteContact(db, id);
    if (!deleted) {
      throw new AppError(404, 'NOT_FOUND', `Contact ${id} not found`);
    }
    res.json({ deleted: true });
  });

  router.post('/import/preview', handleUpload, async (req, res, next) => {
    try {
      if (!req.file) {
        throw new AppError(400, 'FILE_REQUIRED', 'Please upload a .csv or .xlsx file');
      }
      const mapping = parseOrThrow(ImportColumnMappingSchema, req.body ?? {});
      const report = await importService.createPreview(
        db,
        req.file.originalname,
        req.file.buffer,
        mapping,
      );
      res.json(report);
    } catch (err) {
      next(err);
    }
  });

  router.post('/import/confirm', (req, res) => {
    const body = parseOrThrow(ImportConfirmRequestSchema, req.body);
    const result = importService.confirmImport(db, body.importToken);
    res.json(result);
  });

  router.get('/import/:token/report.csv', (req, res) => {
    const token = Array.isArray(req.params.token) ? req.params.token[0] : req.params.token;
    if (!token) {
      throw new AppError(400, 'IMPORT_TOKEN_INVALID', 'Import token is required');
    }
    const csv = importService.getValidationReportCsv(token);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="import-validation-report.csv"');
    res.send(csv);
  });

  return router;
}
