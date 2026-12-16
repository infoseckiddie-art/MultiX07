import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import path from 'node:path';
import { ZodError } from 'zod';
import { AppError } from '../utils/AppError.js';
import env from '../config/env.js';
import logger from '../config/logger.js';
import * as releaseStorage from '../utils/releaseStorage.js';

export function notFoundHandler(req, res) {
  if (req.originalUrl.startsWith('/api')) {
    return res
      .status(404)
      .json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
  }
  return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
}

export function errorHandler(error, req, res, _next) {
  const rawStatus = error?.status;
  let status =
    Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
  let code = typeof error?.code === 'string' ? error.code : 'INTERNAL_ERROR';
  let message = error?.message || 'Something went wrong';
  let details = error?.details;
  let expose = error instanceof AppError && error.expose;

  if (error instanceof ZodError) {
    status = 422;
    code = 'VALIDATION_ERROR';
    message = 'Please check the highlighted fields';
    details = error.issues.map((issue) => ({
      field: issue.path.join('.') || 'body',
      message: issue.message,
    }));
    expose = true;
  } else if (error instanceof mongoose.Error.ValidationError) {
    status = 422;
    code = 'VALIDATION_ERROR';
    message = 'Please check the highlighted fields';
    details = Object.values(error.errors).map((item) => ({
      field: item.path,
      message: item.message,
    }));
    expose = true;
  } else if (error?.code === 11000) {
    status = 409;
    code = 'CONFLICT';
    const field = Object.keys(error.keyPattern || error.keyValue || {})[0] || 'field';
    message = `That ${field} is already in use`;
    details = [{ field, message }];
    expose = true;
  } else if (error instanceof jwt.TokenExpiredError) {
    status = 401;
    code = 'UNAUTHORIZED';
    message = 'Session expired';
    details = undefined;
    expose = true;
  } else if (error instanceof jwt.JsonWebTokenError) {
    status = 401;
    code = 'UNAUTHORIZED';
    message = 'Invalid session token';
    details = undefined;
    expose = true;
  } else if (error?.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Request body is too large';
    details = undefined;
    expose = true;
  } else if (error?.type === 'entity.parse.failed') {
    status = 400;
    code = 'BAD_REQUEST';
    message = 'Invalid JSON body';
    details = undefined;
    expose = true;
  }

  if (req?.file?.path) {
    releaseStorage.deleteLocalReleaseFile(path.basename(req.file.path)).catch(() => {});
  }

  if (status >= 500) {
    logger.error({ err: error, path: req.originalUrl }, 'Unhandled request error');
  }

  if (env.NODE_ENV === 'production' && !expose) {
    status = status >= 500 ? status : 400;
    code = status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST';
    message = status >= 500 ? 'Something went wrong' : 'Request could not be processed';
    details = undefined;
  }

  const body = {
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  };

  res.status(status).json(body);
}

export function apiNotFound(_req, res) {
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
}

export { AppError };
