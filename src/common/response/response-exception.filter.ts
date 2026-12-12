import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isSafeRequestId, type RequestIdState } from '../request-id/request-id';
import type { AppConfig, NodeEnv } from '../../config/env.validation';
import {
  REQUEST_FAILED_MESSAGE,
  UNEXPECTED_ERROR_MESSAGE,
  UNEXPECTED_FAILURE_LOG,
  VALIDATION_FAILED_MESSAGE,
} from '../../constants/messages.constants';
import { HealthUnavailableException } from '../../modules/health/health-unavailable.exception';
import type { HealthReport } from '../../modules/health/health.types';

export interface ErrorResponse {
  statusCode: number;
  success: false;
  message: string;
  errors: string[];
  path: string;
  timestamp: string;
  data?: HealthReport;
}

interface HttpErrorRequest extends RequestIdState {
  originalUrl?: string;
  url?: string;
}

interface HttpErrorResponse {
  headersSent: boolean;
  status(code: number): { json(body: ErrorResponse): void };
}

@Catch()
@Injectable()
export class ResponseExceptionFilter implements ExceptionFilter {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      return;
    }

    const http = host.switchToHttp();
    const request = http.getRequest<HttpErrorRequest>();
    const response = http.getResponse<HttpErrorResponse>();

    const requestId = readRequestId(request);
    const path = readRequestPath(request);
    const timestamp = new Date().toISOString();

    const body = resolveException(
      exception,
      path,
      timestamp,
      this.config.get('NODE_ENV', { infer: true }),
    );

    if (
      isServerFailure(body.statusCode) &&
      !(exception instanceof HealthUnavailableException)
    ) {
      logServerFailure(exception, requestId);
    }

    if (response.headersSent) {
      return;
    }

    response.status(body.statusCode).json(body);
  }
}

function resolveException(
  exception: unknown,
  path: string,
  timestamp: string,
  nodeEnv: NodeEnv,
): ErrorResponse {
  if (exception instanceof HttpException) {
    const statusCode = exception.getStatus();

    if (statusCode === 500) {
      return createErrorResponse(
        statusCode,
        unexpectedClientMessage(exception, nodeEnv),
        path,
        timestamp,
      );
    }

    return httpExceptionBody(exception, statusCode, path, timestamp);
  }

  return createErrorResponse(
    HttpStatus.INTERNAL_SERVER_ERROR,
    unexpectedClientMessage(exception, nodeEnv),
    path,
    timestamp,
  );
}

function httpExceptionBody(
  exception: HttpException,
  statusCode: number,
  path: string,
  timestamp: string,
): ErrorResponse {
  const raw = exception.getResponse();
  const record = isRecord(raw) ? raw : undefined;
  const rawMessage = record === undefined ? raw : record.message;

  const errors = Array.isArray(rawMessage) ? readMessages(rawMessage) : [];

  const body = createErrorResponse(
    statusCode,
    errors.length > 0
      ? VALIDATION_FAILED_MESSAGE
      : (readSingleMessage(rawMessage) ?? summary(record, exception)),
    path,
    timestamp,
    errors,
  );

  if (exception instanceof HealthUnavailableException) {
    body.data = exception.report;
  }

  return body;
}

function createErrorResponse(
  statusCode: number,
  message: string,
  path: string,
  timestamp: string,
  errors: string[] = [],
): ErrorResponse {
  return {
    statusCode,
    success: false,
    message,
    errors,
    path,
    timestamp,
  };
}

function summary(
  record: Record<string, unknown> | undefined,
  exception: HttpException,
): string {
  if (typeof record?.error === 'string' && record.error.trim() !== '') {
    return record.error;
  }

  if (exception.message.trim() !== '') {
    return exception.message;
  }

  return REQUEST_FAILED_MESSAGE;
}

function unexpectedClientMessage(exception: unknown, nodeEnv: NodeEnv): string {
  if (nodeEnv === 'production') {
    return UNEXPECTED_ERROR_MESSAGE;
  }

  return safeExceptionMessage(exception) ?? UNEXPECTED_ERROR_MESSAGE;
}

function logServerFailure(
  exception: unknown,
  requestId: string | undefined,
): void {
  const detail = safeExceptionMessage(exception) ?? UNEXPECTED_FAILURE_LOG;

  Logger.error(
    requestId === undefined ? detail : `${requestId} ${detail}`,
    exception instanceof Error ? exception.stack : undefined,
    ResponseExceptionFilter.name,
  );
}

function readRequestId(request: RequestIdState): string | undefined {
  return typeof request.requestId === 'string' &&
    isSafeRequestId(request.requestId)
    ? request.requestId
    : undefined;
}

function readRequestPath(request: HttpErrorRequest): string {
  if (typeof request.originalUrl === 'string' && request.originalUrl !== '') {
    return request.originalUrl;
  }

  if (typeof request.url === 'string') {
    return request.url;
  }

  return '';
}

function safeExceptionMessage(exception: unknown): string | undefined {
  if (exception instanceof Error && exception.message.trim() !== '') {
    return exception.message;
  }

  if (typeof exception === 'string' && exception.trim() !== '') {
    return exception;
  }

  return undefined;
}

function readSingleMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function readMessages(values: unknown[]): string[] {
  return values.flatMap((item: unknown) => {
    const message = readSingleMessage(item);
    return message === undefined ? [] : [message];
  });
}

function isServerFailure(status: number): boolean {
  return status >= 500;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
