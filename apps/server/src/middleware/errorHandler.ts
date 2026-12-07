import type { ApiErrorResponse } from '@eassyupaay/shared';
import type { NextFunction, Request, Response } from 'express';
import type { Logger } from '../utils/logger.js';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function apiNotFoundHandler(req: Request, res: Response<ApiErrorResponse>) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} not found`,
    },
  });
}

export function createErrorHandler(logger: Logger) {
  return (
    err: unknown,
    req: Request,
    res: Response<ApiErrorResponse>,
    _next: NextFunction,
  ) => {
    if (err instanceof AppError) {
      logger.warn('Handled application error', {
        code: err.code,
        statusCode: err.statusCode,
        path: req.originalUrl,
        message: err.message,
      });
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Unexpected server error';
    logger.error('Unhandled server error', {
      path: req.originalUrl,
      message,
    });

    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
  };
}
