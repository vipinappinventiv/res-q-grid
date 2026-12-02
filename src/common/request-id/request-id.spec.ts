import { resolveRequestId } from './request-id';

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
