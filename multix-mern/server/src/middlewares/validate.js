import { ZodError } from 'zod';
import { validationError } from '../utils/AppError.js';

function replace(target, key, value) {
  try {
    Object.defineProperty(target, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  } catch {
    target[key] = value;
  }
}

export function validate(schemas) {
  return (req, _res, next) => {
    try {
      for (const key of ['params', 'query', 'body']) {
        if (!schemas[key]) continue;
        const parsed = schemas[key].parse(req[key] || {});
        replace(req, key, parsed);
      }
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = error.issues.map((issue) => ({
          field: issue.path.join('.') || 'body',
          message: issue.message,
        }));
        return next(validationError(details));
      }
      next(error);
    }
  };
}

export default validate;
