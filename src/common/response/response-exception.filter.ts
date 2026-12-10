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
} from '../../constants/messages.constants';
import { HealthUnavailableException } from '../../modules/health/health-unavailable.exception';
import type { HealthReport } from '../../modules/health/health.types';

export interface ErrorDetail {
  message: string;
}

export interface ErrorResponse {
  success: false;
  message: string;
  errors: ErrorDetail[];
  data?: HealthReport;
}

interface HttpErrorResponse {
  headersSent: boolean;
  status(code: number): { json(body: ErrorResponse): void };
}

interface ResolvedError {
  status: number;
  body: ErrorResponse;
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
    const response = http.getResponse<HttpErrorResponse>();
    const requestId = readRequestId(http.getRequest<RequestIdState>());
    const resolved = resolveException(
      exception,
      this.config.get('NODE_ENV', { infer: true }),
    );

    if (
      isServerFailure(resolved.status) &&
      !(exception instanceof HealthUnavailableException)
    ) {
      logServerFailure(exception, requestId);
    }

    if (response.headersSent) {
      return;
    }

    response.status(resolved.status).json(resolved.body);
  }
}

function resolveException(exception: unknown, nodeEnv: NodeEnv): ResolvedError {
  if (exception instanceof HttpException) {
    return {
      status: exception.getStatus(),
      body: httpExceptionBody(exception),
    };
  }

  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    body: {
      success: false,
      message: unexpectedClientMessage(exception, nodeEnv),
      errors: [],
    },
  };
}

function httpExceptionBody(exception: HttpException): ErrorResponse {
  const raw = exception.getResponse();
  const record = isRecord(raw) ? raw : undefined;
  const messages = readMessages(record === undefined ? raw : record.message);

  const body: ErrorResponse =
    messages !== undefined && messages.length > 1
      ? {
          success: false,
          message: summary(record, exception),
          errors: messages.map((message) => ({ message })),
        }
      : {
          success: false,
          message: messages?.[0] ?? summary(record, exception),
          errors: [],
        };

  if (exception instanceof HealthUnavailableException) {
    body.data = exception.report;
  }

  return body;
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

function safeExceptionMessage(exception: unknown): string | undefined {
  if (exception instanceof Error && exception.message.trim() !== '') {
    return exception.message;
  }

  if (typeof exception === 'string' && exception.trim() !== '') {
    return exception;
  }

  return undefined;
}

function readMessages(value: unknown): string[] | undefined {
  if (typeof value === 'string') {
    const message = value.trim();
    return message === '' ? undefined : [message];
  }

  if (!Array.isArray(value)) {
    return undefined;
  }

  const messages = value.flatMap((item: unknown) =>
    typeof item === 'string' && item.trim() !== '' ? [item.trim()] : [],
  );

  return messages.length > 0 ? messages : undefined;
}

function isServerFailure(status: number): boolean {
  return status >= 500;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
