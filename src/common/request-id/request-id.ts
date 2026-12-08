import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import { REQUEST_ID_HEADER } from '../../constants/http.constants';

export { REQUEST_ID_HEADER };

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

export function requestIdFor(
  request: IncomingMessage & RequestIdState,
): string {
  if (hasSafeId(request.id)) {
    return request.id;
  }

  if (hasSafeId(request.requestId)) {
    return request.requestId;
  }

  return resolveRequestId(request.headers[REQUEST_ID_HEADER]);
}

export function requestIdMiddleware(
  request: Request & RequestIdState,
  response: Response,
  next: NextFunction,
): void {
  const requestId = requestIdFor(request);
  request.requestId = requestId;
  response.setHeader(REQUEST_ID_HEADER, requestId);
  next();
}

function hasSafeId(value: unknown): value is string {
  return typeof value === 'string' && isSafeRequestId(value);
}
