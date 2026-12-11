import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'x-request-id';
const VALID = /^[\w.-]{8,64}$/;

/** The request's id: the caller's (e.g. the web proxy's) when well-formed, otherwise a fresh one. */
export function requestIdFor(incoming: string | string[] | undefined): string {
  const id = Array.isArray(incoming) ? incoming[0] : incoming;
  return id && VALID.test(id) ? id : randomUUID();
}

/**
 * Tags every request with an id, echoes it in the response header and error
 * bodies, and lets logs reference it, so a user-reported failure can be
 * traced to the exact server log line.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  const id = requestIdFor(req.headers[REQUEST_ID_HEADER]);
  (req as Request & { id?: string }).id = id;
  res.setHeader(REQUEST_ID_HEADER, id);
  next();
}

export function getRequestId(req: Request): string | undefined {
  return (req as Request & { id?: string }).id;
}
