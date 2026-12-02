import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { z, ZodError } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Not found') => new HttpError(404, what, 'NOT_FOUND');

/** Wraps a handler so thrown errors (sync or async) reach the error middleware, and `{data}` is sent for returned values. */
export function handler<T>(fn: (req: Request, res: Response) => T | Promise<T>): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = await fn(req, res);
      if (res.headersSent) return;
      if (out === undefined) res.status(204).end();
      else res.json({ data: out });
    } catch (e) {
      next(e);
    }
  };
}

export function body<S extends z.ZodType>(req: Request, schema: S): z.infer<S> {
  return schema.parse(req.body ?? {});
}

export function intParam(req: Request, name: string): number {
  const raw = req.params[name];
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, `Invalid ${name}`, 'VALIDATION_ERROR');
  return n;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const field = first?.path.join('.');
    res.status(400).json({
      error: {
        message: first ? `${field ? field + ': ' : ''}${first.message}` : 'Invalid request',
        code: 'VALIDATION_ERROR',
        details: err.issues,
      },
    });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { message: err.message, code: err.code, details: err.details } });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { message: 'Malformed JSON body', code: 'BAD_JSON' } });
    return;
  }
  if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: { message: 'That photo is too large (max 12 MB)', code: 'FILE_TOO_LARGE' } });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { message: 'Something went wrong on the server', code: 'INTERNAL' } });
};

export const roundMoney = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
