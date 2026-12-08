import { validateEnv } from './env.validation';

const databaseUrl = 'postgresql://resqgrid:resqgrid@localhost:5432/resqgrid';

function config(overrides: Record<string, unknown> = {}) {
  return {
    NODE_ENV: 'development',
    PORT: '3000',
    DATABASE_URL: databaseUrl,
    ...overrides,
  };
}

describe('validateEnv', () => {
  it('accepts a development configuration', () => {
    expect(validateEnv(config())).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: databaseUrl,
    });
  });

  it('accepts a QA configuration', () => {
    expect(validateEnv(config({ NODE_ENV: 'qa', PORT: '3001' }))).toEqual({
      NODE_ENV: 'qa',
      PORT: 3001,
      DATABASE_URL: databaseUrl,
    });
  });

  it('accepts a production configuration', () => {
    expect(
      validateEnv(config({ NODE_ENV: 'production', PORT: '3002' })),
    ).toEqual({
      NODE_ENV: 'production',
      PORT: 3002,
      DATABASE_URL: databaseUrl,
    });
  });

  it('accepts the postgres protocol', () => {
    const url = 'postgres://resqgrid:resqgrid@localhost:5432/resqgrid';

    expect(validateEnv(config({ DATABASE_URL: url })).DATABASE_URL).toBe(url);
  });

  it('rejects a missing configuration', () => {
    expect(() => validateEnv({})).toThrow(
      [
        'NODE_ENV must be development, qa, or production',
        'PORT must be an integer between 1 and 65535',
        'DATABASE_URL must be a postgresql URL',
      ].join('\n'),
    );
  });

  it.each(['0', '65536', '3000.5', '', 'abc'])(
    'rejects port value %j',
    (port) => {
      expect(() => validateEnv(config({ PORT: port }))).toThrow(
        'PORT must be an integer between 1 and 65535',
      );
    },
  );

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv(config({ NODE_ENV: 'staging' }))).toThrow(
      'NODE_ENV must be development, qa, or production',
    );
  });

  it.each(['', 'http://localhost/resqgrid', 'not a url'])(
    'rejects database URL %j',
    (url) => {
      expect(() => validateEnv(config({ DATABASE_URL: url }))).toThrow(
        'DATABASE_URL must be a postgresql URL',
      );
    },
  );
});
