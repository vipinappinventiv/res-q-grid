import { corsOptionsFor, isAllowedBrowserOrigin } from './web-cors';

describe('web CORS', () => {
  it('allows local web ports outside production', () => {
    expect(
      isAllowedBrowserOrigin('http://localhost:5182', 'development', undefined),
    ).toBe(true);
    expect(
      isAllowedBrowserOrigin('http://127.0.0.1:4173', 'qa', undefined),
    ).toBe(true);
    expect(
      isAllowedBrowserOrigin('https://example.com', 'development', undefined),
    ).toBe(false);
  });

  it('allows only the production origin list', () => {
    expect(
      isAllowedBrowserOrigin(
        'https://app.resqgrid.org',
        'production',
        'https://app.resqgrid.org, https://staging.resqgrid.org',
      ),
    ).toBe(true);
    expect(
      isAllowedBrowserOrigin('http://localhost:5173', 'production', undefined),
    ).toBe(false);
  });

  it('allows the session, organization and idempotency request headers', () => {
    expect(corsOptionsFor('production', undefined).allowedHeaders).toEqual([
      'Content-Type',
      'Authorization',
      'Accept',
      'X-Organization-Id',
      'Idempotency-Key',
    ]);
  });

  it('allows requests that do not send an Origin header', () => {
    const options = corsOptionsFor('production', undefined);
    const origin = options.origin;
    expect(typeof origin).toBe('function');
    if (typeof origin !== 'function') return;
    const callback = jest.fn();
    origin(undefined, callback);
    expect(callback).toHaveBeenCalledWith(null, true);
  });
});
