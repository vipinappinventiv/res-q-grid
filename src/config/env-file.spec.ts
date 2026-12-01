import { resolveEnvFilePath } from './env-file';

describe('resolveEnvFilePath', () => {
  it('uses the development file when NODE_ENV is missing', () => {
    expect(resolveEnvFilePath(undefined)).toEqual(['.env.development']);
    expect(resolveEnvFilePath('')).toEqual(['.env.development']);
    expect(resolveEnvFilePath('   ')).toEqual(['.env.development']);
  });

  it.each([
    ['development', '.env.development'],
    ['qa', '.env.qa'],
    ['production', '.env.production'],
  ])('selects %s file %s', (nodeEnv, file) => {
    expect(resolveEnvFilePath(nodeEnv)).toEqual([file]);
  });

  it('does not load an environment file for an unknown NODE_ENV', () => {
    expect(resolveEnvFilePath('staging')).toEqual([]);
  });
});
