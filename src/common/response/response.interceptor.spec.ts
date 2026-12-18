import { ExecutionContext, StreamableFile } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { Readable } from 'node:stream';
import { APP_NAME } from '../../constants/app.constants';
import { API_RUNNING_MESSAGE } from '../../constants/messages.constants';
import {
  DEFAULT_SUCCESS_MESSAGE,
  RESPONSE_MESSAGE,
  ResponseInterceptor,
  setResponseMessage,
} from './response.interceptor';

function statusHandler(): { name: string } {
  return { name: APP_NAME };
}

function plainHandler(): { name: string } {
  return { name: APP_NAME };
}

Reflect.defineMetadata(RESPONSE_MESSAGE, API_RUNNING_MESSAGE, statusHandler);

describe('ResponseInterceptor', () => {
  const interceptor = new ResponseInterceptor(new Reflector());

  it('wraps a response and uses the handler message', async () => {
    await expect(
      lastValueFrom(
        interceptor.intercept(buildContext(statusHandler), {
          handle: () => of({ name: APP_NAME }),
        }),
      ),
    ).resolves.toEqual({
      success: true,
      message: API_RUNNING_MESSAGE,
      data: { name: APP_NAME },
    });
  });

  it('uses the default message when the handler does not set one', async () => {
    await expect(
      lastValueFrom(
        interceptor.intercept(buildContext(plainHandler), {
          handle: () => of({ name: APP_NAME }),
        }),
      ),
    ).resolves.toEqual({
      success: true,
      message: DEFAULT_SUCCESS_MESSAGE,
      data: { name: APP_NAME },
    });
  });

  it('does not wrap a file response', async () => {
    const file = new StreamableFile(Readable.from(['certificate']));

    await expect(
      lastValueFrom(
        interceptor.intercept(buildContext(plainHandler), {
          handle: () => of(file),
        }),
      ),
    ).resolves.toBe(file);
  });

  it('does not wrap a response that was already sent', async () => {
    await expect(
      lastValueFrom(
        interceptor.intercept(buildContext(plainHandler, true), {
          handle: () => of({ name: APP_NAME }),
        }),
      ),
    ).resolves.toEqual({ name: APP_NAME });
  });

  it('prefers a per-request message set on response locals', async () => {
    const response = {
      headersSent: false,
      locals: {} as Record<string, unknown>,
    };

    await expect(
      lastValueFrom(
        interceptor.intercept(buildContext(plainHandler, false, response), {
          handle: () => {
            setResponseMessage(response, 'Join request approved successfully.');
            return of({ ok: true });
          },
        }),
      ),
    ).resolves.toEqual({
      success: true,
      message: 'Join request approved successfully.',
      data: { ok: true },
    });
  });

  it('does not leak per-request messages across concurrent responses', async () => {
    const firstResponse = {
      headersSent: false,
      locals: {} as Record<string, unknown>,
    };
    const secondResponse = {
      headersSent: false,
      locals: {} as Record<string, unknown>,
    };

    const [first, second] = await Promise.all([
      lastValueFrom(
        interceptor.intercept(
          buildContext(plainHandler, false, firstResponse),
          {
            handle: () => {
              setResponseMessage(
                firstResponse,
                'Join request approved successfully.',
              );
              return of({ path: 'approve' });
            },
          },
        ),
      ),
      lastValueFrom(
        interceptor.intercept(
          buildContext(plainHandler, false, secondResponse),
          {
            handle: () => {
              setResponseMessage(
                secondResponse,
                'Join request rejected successfully.',
              );
              return of({ path: 'reject' });
            },
          },
        ),
      ),
    ]);

    expect(first).toEqual({
      success: true,
      message: 'Join request approved successfully.',
      data: { path: 'approve' },
    });
    expect(second).toEqual({
      success: true,
      message: 'Join request rejected successfully.',
      data: { path: 'reject' },
    });
  });
});

class SampleController {}

function buildContext(
  handler: () => { name: string },
  headersSent = false,
  response: {
    headersSent: boolean;
    locals?: Record<string, unknown>;
  } = { headersSent },
): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => SampleController,
    switchToHttp: () => ({
      getResponse: () => response,
    }),
  } as ExecutionContext;
}
