import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  it('accepts a development configuration', () => {
    expect(validateEnv({ NODE_ENV: 'development', PORT: '3000' })).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
    });
  });

  it('accepts a QA configuration', () => {
    expect(validateEnv({ NODE_ENV: 'qa', PORT: '3001' })).toEqual({
      NODE_ENV: 'qa',
      PORT: 3001,
    });
  });

  it('accepts a production configuration', () => {
    expect(validateEnv({ NODE_ENV: 'production', PORT: '3002' })).toEqual({
      NODE_ENV: 'production',
      PORT: 3002,
    });
  });

  it('rejects a missing configuration', () => {
    expect(() => validateEnv({})).toThrow(
      [
        'NODE_ENV must be development, qa, or production',
        'PORT must be an integer between 1 and 65535',
      ].join('\n'),
    );
  });

  it.each(['0', '65536', '3000.5', '', 'abc'])(
    'rejects port value %j',
    (port) => {
      expect(() =>
        validateEnv({ NODE_ENV: 'development', PORT: port }),
      ).toThrow('PORT must be an integer between 1 and 65535');
    },
  );

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ NODE_ENV: 'staging', PORT: '3000' })).toThrow(
      'NODE_ENV must be development, qa, or production',
    );
  });
});
