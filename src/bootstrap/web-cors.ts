import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

import type { NodeEnv } from '../config/env.validation';

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * Development and QA accept any local web port because Vite picks a free port.
 * Production accepts only the comma-separated WEB_ORIGINS list.
 * Requests without an Origin header (the mobile app, curl) are not browser CORS.
 */
export function isAllowedBrowserOrigin(
  origin: string,
  nodeEnv: NodeEnv,
  webOrigins: string | undefined,
): boolean {
  if (nodeEnv !== 'production') {
    return LOCAL_ORIGIN.test(origin);
  }
  return (webOrigins ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .includes(origin);
}

export function corsOptionsFor(
  nodeEnv: NodeEnv,
  webOrigins: string | undefined,
): CorsOptions {
  return {
    origin: (origin, callback) => {
      if (!origin || isAllowedBrowserOrigin(origin, nodeEnv, webOrigins)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'X-Organization-Id',
      'Idempotency-Key',
    ],
    credentials: false,
  };
}
