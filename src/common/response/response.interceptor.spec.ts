import { ExecutionContext, StreamableFile } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { Readable } from 'node:stream';
import {
  DEFAULT_SUCCESS_MESSAGE,
  RESPONSE_MESSAGE,
  ResponseInterceptor,
} from './response.interceptor';

function statusHandler(): { name: string } {
  return { name: 'ResQGrid' };
}

function plainHandler(): { name: string } {
  return { name: 'ResQGrid' };
}

Reflect.defineMetadata(RESPONSE_MESSAGE, 'API is running', statusHandler);

describe('ResponseInterceptor', () => {
  const interceptor = new ResponseInterceptor(new Reflector());

  it('wraps a response and uses the handler message', async () => {
    await expect(
      lastValueFrom(
        interceptor.intercept(buildContext(statusHandler), {
          handle: () => of({ name: 'ResQGrid' }),
        }),
      ),
    ).resolves.toEqual({
      success: true,
      message: 'API is running',
      data: { name: 'ResQGrid' },
    });
  });

  it('uses the default message when the handler does not set one', async () => {
    await expect(
      lastValueFrom(
        interceptor.intercept(buildContext(plainHandler), {
          handle: () => of({ name: 'ResQGrid' }),
        }),
      ),
    ).resolves.toEqual({
      success: true,
      message: DEFAULT_SUCCESS_MESSAGE,
      data: { name: 'ResQGrid' },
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
          handle: () => of({ name: 'ResQGrid' }),
        }),
      ),
    ).resolves.toEqual({ name: 'ResQGrid' });
  });
});

class SampleController {}

function buildContext(
  handler: () => { name: string },
  headersSent = false,
): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => SampleController,
    switchToHttp: () => ({
      getResponse: () => ({ headersSent }),
    }),
  } as ExecutionContext;
}
