import {
  ArgumentsHost,
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig, NodeEnv } from '../../config/env.validation';
import {
  REGISTER_CONFLICT_MESSAGE,
  REGISTER_EMAIL_DELIVERY_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
  UNEXPECTED_ERROR_MESSAGE,
  UNEXPECTED_FAILURE_LOG,
  VALIDATION_FAILED_MESSAGE,
} from '../../constants/messages.constants';
import { HealthUnavailableException } from '../../modules/health/health-unavailable.exception';
import type { HealthReport } from '../../modules/health/health.types';
import { ResponseExceptionFilter } from './response-exception.filter';

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const unreadyReport: HealthReport = {
  status: 'degraded',
  ready: false,
  checks: {
    application: { status: 'up' },
    database: { status: 'down' },
    redis: { status: 'up' },
  },
};

describe('ResponseExceptionFilter', () => {
  let errorSpy: jest.SpiedFunction<typeof Logger.error>;

  beforeEach(() => {
    errorSpy = jest.spyOn(Logger, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('maps a known HTTP error and does not log it', () => {
    const { host, status, json } = buildHost(false, 'http', undefined, '/');

    filterFor('development').catch(new NotFoundException('Cannot GET /'), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      statusCode: 404,
      success: false,
      message: 'Cannot GET /',
      errors: [],
      path: '/',
      timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('maps HealthUnavailableException to 503 with report data and does not log', () => {
    const { host, status, json } = buildHost(
      false,
      'http',
      undefined,
      '/health',
    );

    filterFor('development').catch(
      new HealthUnavailableException(unreadyReport),
      host,
    );

    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith({
      statusCode: 503,
      success: false,
      message: SERVICE_UNAVAILABLE_MESSAGE,
      errors: [],
      path: '/health',
      timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
      data: unreadyReport,
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('maps ConflictException and ServiceUnavailableException with empty errors', () => {
    const conflict = buildHost(
      false,
      'http',
      undefined,
      '/api/v1/auth/register',
    );
    filterFor('development').catch(
      new ConflictException(REGISTER_CONFLICT_MESSAGE),
      conflict.host,
    );

    expect(conflict.status).toHaveBeenCalledWith(409);
    expect(conflict.json).toHaveBeenCalledWith({
      statusCode: 409,
      success: false,
      message: REGISTER_CONFLICT_MESSAGE,
      errors: [],
      path: '/api/v1/auth/register',
      timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
    });

    const unavailable = buildHost(
      false,
      'http',
      undefined,
      '/api/v1/auth/register',
    );
    filterFor('development').catch(
      new ServiceUnavailableException(REGISTER_EMAIL_DELIVERY_MESSAGE),
      unavailable.host,
    );

    expect(unavailable.status).toHaveBeenCalledWith(503);
    expect(unavailable.json).toHaveBeenCalledWith({
      statusCode: 503,
      success: false,
      message: REGISTER_EMAIL_DELIVERY_MESSAGE,
      errors: [],
      path: '/api/v1/auth/register',
      timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
    });
  });

  it('keeps all validation messages in errors for single and multiple errors', () => {
    const single = buildHost(false, 'http', undefined, '/api/v1/auth/register');
    filterFor('development').catch(
      new BadRequestException(['property emails should not exist']),
      single.host,
    );

    expect(single.status).toHaveBeenCalledWith(400);
    expect(single.json).toHaveBeenCalledWith({
      statusCode: 400,
      success: false,
      message: VALIDATION_FAILED_MESSAGE,
      errors: ['property emails should not exist'],
      path: '/api/v1/auth/register',
      timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
    });

    const multi = buildHost(false, 'http', undefined, '/api/v1/auth/register');
    filterFor('development').catch(
      new BadRequestException([
        'property emails should not exist',
        'property emailsTwo should not exist',
      ]),
      multi.host,
    );

    expect(multi.status).toHaveBeenCalledWith(400);
    expect(multi.json).toHaveBeenCalledWith({
      statusCode: 400,
      success: false,
      message: VALIDATION_FAILED_MESSAGE,
      errors: [
        'property emails should not exist',
        'property emailsTwo should not exist',
      ],
      path: '/api/v1/auth/register',
      timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('returns the real unexpected error message outside production and logs the stack', () => {
    const { host, status, json } = buildHost();
    const error = new Error('column quantity does not exist');

    filterFor('development').catch(error, host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      success: false,
      message: 'column quantity does not exist',
      errors: [],
      path: '/api/v1/test',
      timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
    });
    expect(errorSpy).toHaveBeenCalledWith(
      'column quantity does not exist',
      error.stack,
      ResponseExceptionFilter.name,
    );
  });

  it('hides an unexpected error message in production and still logs it', () => {
    const { host, json } = buildHost();
    const error = new Error('column quantity does not exist');

    filterFor('production').catch(error, host);

    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      success: false,
      message: UNEXPECTED_ERROR_MESSAGE,
      errors: [],
      path: '/api/v1/test',
      timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
    });
    expect(errorSpy).toHaveBeenCalledWith(
      'column quantity does not exist',
      error.stack,
      ResponseExceptionFilter.name,
    );
  });

  it('does not put an unknown thrown value in the response or the log', () => {
    const { host, json } = buildHost();

    filterFor('development').catch({ password: 'secret' }, host);

    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      success: false,
      message: UNEXPECTED_ERROR_MESSAGE,
      errors: [],
      path: '/api/v1/test',
      timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
    });
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('secret');
    expect(errorSpy).toHaveBeenCalledWith(
      UNEXPECTED_FAILURE_LOG,
      undefined,
      ResponseExceptionFilter.name,
    );
  });

  it('adds a safe request id to a server-error log', () => {
    const { host } = buildHost(false, 'http', 'pickup-42');
    const error = new Error('column quantity does not exist');

    filterFor('production').catch(error, host);

    expect(errorSpy).toHaveBeenCalledWith(
      'pickup-42 column quantity does not exist',
      error.stack,
      ResponseExceptionFilter.name,
    );
  });

  it('does not log an unsafe request id', () => {
    const { host } = buildHost(false, 'http', 'bad id');
    const error = new Error('disk full');

    filterFor('production').catch(error, host);

    expect(errorSpy).toHaveBeenCalledWith(
      'disk full',
      error.stack,
      ResponseExceptionFilter.name,
    );
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('bad id');
  });

  it('does not write a response that was already sent', () => {
    const { host, status, json } = buildHost(true);

    filterFor('production').catch(new Error('port closed'), host);

    expect(status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('ignores a non-HTTP host', () => {
    const { host, status, json } = buildHost(false, 'rpc');

    filterFor('development').catch(new Error('queue failed'), host);

    expect(status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

function filterFor(nodeEnv: NodeEnv): ResponseExceptionFilter {
  const config = {
    get: (key: keyof AppConfig) => {
      if (key !== 'NODE_ENV') {
        throw new Error(`unexpected config key ${key}`);
      }

      return nodeEnv;
    },
  } as unknown as ConfigService<AppConfig, true>;

  return new ResponseExceptionFilter(config);
}

function buildHost(
  headersSent = false,
  type: 'http' | 'rpc' = 'http',
  requestId?: string,
  originalUrl = '/api/v1/test',
) {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  const host = {
    getType: () => type,
    switchToHttp: () => ({
      getRequest: () => ({ requestId, originalUrl }),
      getResponse: () => ({ headersSent, status, json }),
    }),
  } as ArgumentsHost;

  return { host, status, json };
}
