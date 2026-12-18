import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  SetMetadata,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, map } from 'rxjs';
import { DEFAULT_SUCCESS_MESSAGE } from '../../constants/messages.constants';

export { DEFAULT_SUCCESS_MESSAGE };

export const RESPONSE_MESSAGE = 'response_message';

/** Express `res.locals` key for a per-request success message override. */
export const RESPONSE_MESSAGE_LOCALS_KEY = 'responseMessage';

export const ResponseMessage = (message: string) =>
  SetMetadata(RESPONSE_MESSAGE, message);

export function setResponseMessage(
  response: { locals?: Record<string, unknown> },
  message: string,
): void {
  if (response.locals === undefined) {
    response.locals = {};
  }
  response.locals[RESPONSE_MESSAGE_LOCALS_KEY] = message;
}

export interface SuccessResponse<T> {
  success: true;
  message: string;
  data: T;
}

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      //controller ka result bina transformation ke aage bhejo.
      return next.handle();
    }

    const response = context.switchToHttp().getResponse<{
      headersSent: boolean;
      locals?: Record<string, unknown>;
    }>();

    //kisi route ne manually response send kar diya ho.
    if (response.headersSent) {
      return next.handle();
    }

    const message =
      readLocalsResponseMessage(response.locals) ??
      this.reflector.getAllAndOverride<string>(RESPONSE_MESSAGE, [
        context.getHandler(),
        context.getClass(),
      ]) ??
      DEFAULT_SUCCESS_MESSAGE;

    //next.handle() controller execution ka Observable deta hai,
    // aur return us Observable ko interceptor ke caller (NestJS pipeline) tak pahunchata hai.
    // controller ka result transform karke aage bhejo.
    return next.handle().pipe(
      map((data: unknown) => {
        if (data instanceof StreamableFile) {
          return data;
        }

        const resolvedMessage =
          readLocalsResponseMessage(response.locals) ?? message;

        return {
          success: true,
          message: resolvedMessage,
          data: data ?? null,
        };
      }),
    );
  }
}

function readLocalsResponseMessage(
  locals: Record<string, unknown> | undefined,
): string | undefined {
  const value = locals?.[RESPONSE_MESSAGE_LOCALS_KEY];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
