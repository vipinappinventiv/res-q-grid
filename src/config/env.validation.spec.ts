import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  it('uses port 3000 when PORT is missing', () => {
    expect(validateEnv({})).toEqual({ PORT: 3000 });
  });

  it('accepts a numeric port string', () => {
    expect(validateEnv({ PORT: '4000' })).toEqual({ PORT: 4000 });
  });

  it.each(['abc', '0', '65536', '3000.5', ''])(
    'rejects invalid PORT value %j',
    (port) => {
      expect(() => validateEnv({ PORT: port })).toThrow(
        'PORT must be an integer between 1 and 65535',
      );
    },
  );
});
