import {
  CreateTemplateSchema,
  TemplateListQuerySchema,
  UpdateTemplateSchema,
} from '@eassyupaay/shared';
import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.js';
import type { TemplatesService } from '../services/templatesService.js';

const SyncBodySchema = z.object({
  wabaId: z.string().trim().min(1).optional(),
});

function paramStr(raw: string | string[] | undefined, label: string): string {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val || !val.trim()) {
    throw new AppError(400, 'INVALID_PARAM', `Missing ${label}`);
  }
  return val;
}

export function createTemplatesRouter(templatesService: TemplatesService): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const parsed = TemplateListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid template query', parsed.error.flatten());
    }
    res.json(templatesService.listCachedTemplates(parsed.data));
  });

  // Fixed /sync route registered before parameterized /:wabaId/:name/:language
  router.post('/sync', async (req, res, next) => {
    try {
      const parsed = SyncBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid sync request', parsed.error.flatten());
      }
      const result = await templatesService.syncTemplates(parsed.data.wabaId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const parsed = CreateTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid template payload',
          parsed.error.flatten(),
        );
      }
      const created = await templatesService.createTemplate(parsed.data);
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:wabaId/:name/:language', async (req, res, next) => {
    try {
      const wabaId = paramStr(req.params.wabaId, 'wabaId');
      const name = paramStr(req.params.name, 'name');
      const language = paramStr(req.params.language, 'language');
      const template = await templatesService.getTemplateDetail(wabaId, name, language);
      res.json(template);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:wabaId/:name/:language', async (req, res, next) => {
    try {
      const wabaId = paramStr(req.params.wabaId, 'wabaId');
      const name = paramStr(req.params.name, 'name');
      const language = paramStr(req.params.language, 'language');
      const parsed = UpdateTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid template update payload',
          parsed.error.flatten(),
        );
      }
      const updated = await templatesService.updateTemplate(wabaId, name, language, parsed.data);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:wabaId/:name/:language', async (req, res, next) => {
    try {
      const wabaId = paramStr(req.params.wabaId, 'wabaId');
      const name = paramStr(req.params.name, 'name');
      const language = paramStr(req.params.language, 'language');
      await templatesService.deleteTemplate(wabaId, name, language);
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
