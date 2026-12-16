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

export const ResponseMessage = (message: string) =>
  SetMetadata(RESPONSE_MESSAGE, message);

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
    }>();

    //kisi route ne manually response send kar diya ho.
    if (response.headersSent) {
      return next.handle();
    }

    const message =
      this.reflector.getAllAndOverride<string>(RESPONSE_MESSAGE, [
        context.getHandler(),
        context.getClass(),
      ]) ?? DEFAULT_SUCCESS_MESSAGE;

    //next.handle() controller execution ka Observable deta hai,
    // aur return us Observable ko interceptor ke caller (NestJS pipeline) tak pahunchata hai.
    // controller ka result transform karke aage bhejo.
    return next.handle().pipe(
      map((data: unknown) => {
        if (data instanceof StreamableFile) {
          return data;
        }

        return {
          success: true,
          message,
          data: data ?? null,
        };
      }),
    );
  }
}
