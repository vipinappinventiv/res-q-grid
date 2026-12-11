import { Logger } from '@nestjs/common';
import { BOOTSTRAP_CONTEXT } from '../constants/app.constants';
import { STARTUP_FAILURE_MESSAGE } from '../constants/messages.constants';

export function handleStartupFailure(
  error: unknown,
  exit: (code: number) => void = (code) => {
    process.exit(code);
  },
): void {
  const message = startupErrorMessage(error);
  const stack = error instanceof Error ? error.stack : undefined;

  // NestFactory.create(..., { bufferLogs: true }) keeps Logger.error in memory
  // until app.listen succeeds. Flush first so a failed listen/init still prints.
  Logger.flush();
  Logger.error(message, stack, BOOTSTRAP_CONTEXT);
  exit(1);
}

function startupErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') {
    return error.message;
  }

  if (typeof error === 'string' && error.trim() !== '') {
    return error;
  }

  return STARTUP_FAILURE_MESSAGE;
}
