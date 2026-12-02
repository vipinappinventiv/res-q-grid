import { Logger } from '@nestjs/common';

export function handleStartupFailure(
  error: unknown,
  exit: (code: number) => void = (code) => {
    process.exit(code);
  },
): void {
  const message = startupErrorMessage(error);
  const stack = error instanceof Error ? error.stack : undefined;

  Logger.error(message, stack, 'Bootstrap');
  exit(1);
}

function startupErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') {
    return error.message;
  }

  if (typeof error === 'string' && error.trim() !== '') {
    return error;
  }

  return 'Application failed to start';
}
