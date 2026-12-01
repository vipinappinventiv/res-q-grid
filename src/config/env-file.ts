const ENV_FILES = {
  development: '.env.development',
  qa: '.env.qa',
  production: '.env.production',
} as const;

export function resolveEnvFilePath(nodeEnv: string | undefined): string[] {
  const selected = nodeEnv?.trim() ? nodeEnv.trim() : 'development';

  if (
    selected === 'development' ||
    selected === 'qa' ||
    selected === 'production'
  ) {
    return [ENV_FILES[selected]];
  }

  return [];
}
