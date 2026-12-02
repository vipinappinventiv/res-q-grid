import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'x-request-id';

const SAFE_REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;

export interface RequestIdState {
  requestId?: string;
}

export function isSafeRequestId(value: string): boolean {
  return SAFE_REQUEST_ID.test(value);
}

export function resolveRequestId(
  header: unknown,
  generate: () => string = randomUUID,
): string {
  if (typeof header === 'string') {
    const requestId = header.trim();

    if (isSafeRequestId(requestId)) {
      return requestId;
    }
  }

  return generate();
}

export function requestIdMiddleware(
  request: Request & RequestIdState,
  response: Response,
  next: NextFunction,
): void {
  console.log('requestIdMiddleware', request.headers);
  const requestId = resolveRequestId(request.headers[REQUEST_ID_HEADER]);
  console.log('requestId', requestId);
  request.requestId = requestId;
  console.log('request', request);
  response.setHeader('X-Request-Id', requestId);
  next();
}
