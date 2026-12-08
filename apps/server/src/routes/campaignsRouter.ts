import {
  CampaignListQuerySchema,
  CampaignPreviewRequestSchema,
  CreateCampaignSchema,
  UpdateCampaignSchema,
} from '@eassyupaay/shared';
import { Router } from 'express';
import { AppError } from '../middleware/errorHandler.js';
import type { CampaignsService } from '../services/campaignsService.js';

function parseIdParam(raw: string | string[] | undefined): number {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const id = Number(val);
  if (!val || !Number.isInteger(id) || id <= 0) {
    throw new AppError(400, 'INVALID_ID', 'Invalid campaign ID');
  }
  return id;
}

export function createCampaignsRouter(campaignsService: CampaignsService): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const parsed = CampaignListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid campaign query', parsed.error.flatten());
    }
    res.json(campaignsService.listCampaigns(parsed.data));
  });

  // Fixed /preview route before /:id
  router.post('/preview', (req, res) => {
    const parsed = CampaignPreviewRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid campaign preview payload',
        parsed.error.flatten(),
      );
    }
    res.json(campaignsService.previewCampaign(parsed.data));
  });

  router.get('/:id', (req, res) => {
    const id = parseIdParam(req.params.id);
    const page = Number(req.query.page ?? 1) || 1;
    const pageSize = Number(req.query.pageSize ?? 50) || 50;
    res.json(campaignsService.getCampaignDetail(id, page, pageSize));
  });

  router.post('/', (req, res) => {
    const parsed = CreateCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid campaign payload',
        parsed.error.flatten(),
      );
    }
    const created = campaignsService.createCampaign(parsed.data);
    res.status(201).json(created);
  });

  router.patch('/:id', (req, res) => {
    const id = parseIdParam(req.params.id);
    const parsed = UpdateCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid campaign update payload',
        parsed.error.flatten(),
      );
    }
    res.json(campaignsService.updateCampaign(id, parsed.data));
  });

  router.delete('/:id', (req, res) => {
    const id = parseIdParam(req.params.id);
    const deleted = campaignsService.deleteCampaign(id);
    if (!deleted) {
      throw new AppError(404, 'NOT_FOUND', `Campaign ${id} not found`);
    }
    res.json({ deleted: true });
  });

  return router;
}
