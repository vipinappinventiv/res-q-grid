import type { Request, Response } from 'express';
import { REQUEST_ID_HEADER } from '../../constants/http.constants';
import { requestIdMiddleware, resolveRequestId } from './request-id';
import type { RequestIdState } from './request-id';

const generatedId = '11111111-1111-4111-8111-111111111111';

describe('resolveRequestId', () => {
  const generate = (): string => generatedId;

  it('keeps one safe incoming token', () => {
    expect(resolveRequestId(' pickup-42 ', generate)).toBe('pickup-42');
  });

  it.each(['', '   ', 'bad id', 'pickup/42', 'id\ninjected', 'x'.repeat(129)])(
    'replaces an unsafe token: %j',
    (header) => {
      expect(resolveRequestId(header, generate)).toBe(generatedId);
    },
  );

  it('replaces a repeated header', () => {
    expect(resolveRequestId(['pickup-42', 'other-id'], generate)).toBe(
      generatedId,
    );
  });

  it('generates an id when the header is missing', () => {
    expect(resolveRequestId(undefined, generate)).toBe(generatedId);
  });
});

describe('requestIdMiddleware', () => {
  it('reuses a safe id already assigned to the request', () => {
    const request = { headers: {}, id: 'pickup-42' } as Request &
      RequestIdState;
    const setHeader = jest.fn();

    requestIdMiddleware(
      request,
      { setHeader } as unknown as Response,
      () => undefined,
    );

    expect(request.requestId).toBe('pickup-42');
    expect(setHeader).toHaveBeenCalledWith(REQUEST_ID_HEADER, 'pickup-42');
  });

  it('does not reuse an unsafe id already assigned to the request', () => {
    const request = { headers: {}, id: 'bad id' } as Request & RequestIdState;
    const setHeader = jest.fn();

    requestIdMiddleware(
      request,
      { setHeader } as unknown as Response,
      () => undefined,
    );

    expect(request.requestId).not.toBe('bad id');
    expect(setHeader).toHaveBeenCalledWith(
      REQUEST_ID_HEADER,
      request.requestId,
    );
  });
});
