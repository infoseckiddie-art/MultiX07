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
  let status = error.status || 500;
  let code = error.code || 'INTERNAL_ERROR';
  let message = error.message || 'Something went wrong';
  let details = error.details;

  if (error instanceof ZodError) {
    status = 422;
    code = 'VALIDATION_ERROR';
    message = 'Please check the highlighted fields';
    details = error.issues.map((issue) => ({
      field: issue.path.join('.') || 'body',
      message: issue.message,
    }));
  } else if (error instanceof mongoose.Error.ValidationError) {
    status = 422;
    code = 'VALIDATION_ERROR';
    message = 'Please check the highlighted fields';
    details = Object.values(error.errors).map((item) => ({
      field: item.path,
      message: item.message,
    }));
  } else if (error?.code === 11000) {
    status = 409;
    code = 'CONFLICT';
    const field = Object.keys(error.keyPattern || error.keyValue || {})[0] || 'field';
    message = `That ${field} is already in use`;
    details = [{ field, message }];
  } else if (error instanceof jwt.TokenExpiredError) {
    status = 401;
    code = 'UNAUTHORIZED';
    message = 'Session expired';
  } else if (error instanceof jwt.JsonWebTokenError) {
    status = 401;
    code = 'UNAUTHORIZED';
    message = 'Invalid session token';
  } else if (error.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Request body is too large';
  } else if (error.type === 'entity.parse.failed') {
    status = 400;
    code = 'BAD_REQUEST';
    message = 'Invalid JSON body';
  }

  if (req?.file?.path) {
    releaseStorage.deleteLocalReleaseFile(path.basename(req.file.path)).catch(() => {});
  }

  if (status >= 500) {
    logger.error({ err: error, path: req.originalUrl }, 'Unhandled request error');
  }

  const body = {
    success: false,
    error: {
      code,
      message: env.NODE_ENV === 'production' && status >= 500 ? 'Something went wrong' : message,
      ...(details ? { details } : {}),
    },
  };

  res.status(status).json(body);
}

export function apiNotFound(_req, res) {
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
}

export { AppError };
