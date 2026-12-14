import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
  normalizeEmail,
  normalizeFullName,
  normalizePhone,
} from '../common/identity/normalize';
import {
  ADMIN_BOOTSTRAP_EXIT_CANCELLED,
  ADMIN_BOOTSTRAP_EXIT_FAILURE,
  ADMIN_BOOTSTRAP_EXIT_SUCCESS,
  ADMIN_BOOTSTRAP_EXIT_VALIDATION,
  ADMIN_BOOTSTRAP_PASSWORD_MAX_LENGTH,
  ADMIN_BOOTSTRAP_PASSWORD_MIN_LENGTH,
  SUPER_ADMIN_ALREADY_EXISTS_MESSAGE,
  SUPER_ADMIN_CREATED_MESSAGE,
  SUPER_ADMIN_SHUTDOWN_FAILURE_MESSAGE,
} from '../constants/admin-bootstrap.constants';
import { AdminBootstrapModule } from './admin-bootstrap.module';
import {
  AdminBootstrapAlreadyExistsError,
  AdminBootstrapEmailTakenError,
  AdminBootstrapService,
  AdminBootstrapUniqueViolationError,
  type AdminBootstrapInput,
} from './admin-bootstrap.service';
import {
  createCloseOnce,
  formatUnexpectedBootstrapFailure,
  resolveBootstrapNodeEnv,
  UnsupportedBootstrapNodeEnvError,
} from './admin-bootstrap.support';

const CLI_CONTEXT = 'AdminBootstrap';

async function main(): Promise<void> {
  let nodeEnv: ReturnType<typeof resolveBootstrapNodeEnv>;
  try {
    nodeEnv = resolveBootstrapNodeEnv(process.env.NODE_ENV);
  } catch (error: unknown) {
    const message =
      error instanceof UnsupportedBootstrapNodeEnvError
        ? error.message
        : 'Invalid NODE_ENV';
    Logger.error(message, undefined, CLI_CONTEXT);
    process.exitCode = ADMIN_BOOTSTRAP_EXIT_VALIDATION;
    return;
  }

  process.env.NODE_ENV = nodeEnv;
  Logger.log(`Selected environment: ${nodeEnv}`, CLI_CONTEXT);

  if (nodeEnv === 'qa' || nodeEnv === 'production') {
    const confirmed = await confirmSensitiveEnvironment(nodeEnv);
    if (!confirmed) {
      Logger.warn('Bootstrap cancelled by operator.', CLI_CONTEXT);
      process.exitCode = ADMIN_BOOTSTRAP_EXIT_CANCELLED;
      return;
    }
  }

  let inputValues: AdminBootstrapInput;

  try {
    inputValues = await collectBootstrapInput();
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Invalid bootstrap input';
    Logger.error(message, undefined, CLI_CONTEXT);
    process.exitCode = ADMIN_BOOTSTRAP_EXIT_VALIDATION;
    return;
  }

  const app = await NestFactory.createApplicationContext(AdminBootstrapModule, {
    bufferLogs: true,
    logger: ['error', 'warn', 'log'],
  });

  const closeApp = createCloseOnce(async () => {
    await app.close();
  });

  const detachSignalHandlers = attachShutdownSignals(closeApp);

  try {
    const service = app.get(AdminBootstrapService);
    const created = await service.bootstrap(inputValues);
    Logger.log(
      `${SUPER_ADMIN_CREATED_MESSAGE} id=${created.id} email=${created.email}`,
      CLI_CONTEXT,
    );
    if (process.exitCode === undefined || process.exitCode === 0) {
      process.exitCode = ADMIN_BOOTSTRAP_EXIT_SUCCESS;
    }
  } catch (error: unknown) {
    // Signal handlers may close the DB pool mid-transaction; keep CANCELLED.
    if (process.exitCode === ADMIN_BOOTSTRAP_EXIT_CANCELLED) {
      return;
    }

    if (error instanceof AdminBootstrapAlreadyExistsError) {
      Logger.error(SUPER_ADMIN_ALREADY_EXISTS_MESSAGE, undefined, CLI_CONTEXT);
      process.exitCode = ADMIN_BOOTSTRAP_EXIT_CANCELLED;
      return;
    }

    if (
      error instanceof AdminBootstrapEmailTakenError ||
      error instanceof AdminBootstrapUniqueViolationError
    ) {
      Logger.error(error.message, undefined, CLI_CONTEXT);
      process.exitCode = ADMIN_BOOTSTRAP_EXIT_CANCELLED;
      return;
    }

    Logger.error(
      formatUnexpectedBootstrapFailure(error),
      undefined,
      CLI_CONTEXT,
    );
    process.exitCode = ADMIN_BOOTSTRAP_EXIT_FAILURE;
  } finally {
    detachSignalHandlers();
    try {
      await closeApp();
    } catch {
      Logger.error(
        SUPER_ADMIN_SHUTDOWN_FAILURE_MESSAGE,
        undefined,
        CLI_CONTEXT,
      );
      if (process.exitCode === undefined || process.exitCode === 0) {
        process.exitCode = ADMIN_BOOTSTRAP_EXIT_FAILURE;
      }
    }
  }
}

function attachShutdownSignals(closeApp: () => Promise<void>): () => void {
  const onSignal = (signal: NodeJS.Signals): void => {
    Logger.warn(
      `Received ${signal}. Closing Super Admin bootstrap context.`,
      CLI_CONTEXT,
    );
    if (process.exitCode === undefined || process.exitCode === 0) {
      process.exitCode = ADMIN_BOOTSTRAP_EXIT_CANCELLED;
    }

    void closeApp().catch(() => {
      Logger.error(
        SUPER_ADMIN_SHUTDOWN_FAILURE_MESSAGE,
        undefined,
        CLI_CONTEXT,
      );
      if (process.exitCode === undefined || process.exitCode === 0) {
        process.exitCode = ADMIN_BOOTSTRAP_EXIT_FAILURE;
      }
    });
  };

  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  return () => {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  };
}

async function confirmSensitiveEnvironment(nodeEnv: string): Promise<boolean> {
  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question(
      `Type "yes" to continue Super Admin bootstrap against ${nodeEnv}: `,
    );
    return answer.trim().toLowerCase() === 'yes';
  } finally {
    rl.close();
  }
}

async function collectBootstrapInput(): Promise<AdminBootstrapInput> {
  const rl = createInterface({ input, output });
  let fullName: string;
  let email: string;
  let phone: string;

  try {
    const fullNameRaw = await rl.question('Full name: ');
    fullName = normalizeFullName(fullNameRaw);
    if (fullName.length === 0) {
      throw new Error('Full name is required');
    }

    const emailRaw = await rl.question('Email: ');
    email = normalizeEmail(emailRaw);
    if (!isValidEmail(email)) {
      throw new Error('Email must be a valid email address');
    }

    const phoneRaw = await rl.question('Phone (E.164): ');
    try {
      phone = normalizePhone(phoneRaw);
    } catch {
      throw new Error('Phone must be a valid E.164 number');
    }
  } finally {
    rl.close();
  }

  const password = await readHiddenInput('Password: ');
  validatePassword(password);
  const confirmation = await readHiddenInput('Confirm password: ');
  if (password !== confirmation) {
    throw new Error('Password and confirmation do not match');
  }

  return { fullName, email, phone, password };
}

function validatePassword(password: string): void {
  if (
    password.length < ADMIN_BOOTSTRAP_PASSWORD_MIN_LENGTH ||
    password.length > ADMIN_BOOTSTRAP_PASSWORD_MAX_LENGTH
  ) {
    throw new Error(
      `Password must be between ${ADMIN_BOOTSTRAP_PASSWORD_MIN_LENGTH} and ${ADMIN_BOOTSTRAP_PASSWORD_MAX_LENGTH} characters`,
    );
  }
}

function isValidEmail(email: string): boolean {
  return (
    email.length > 0 &&
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

async function readHiddenInput(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    output.write(prompt);

    const wasRaw = input.isRaw;
    if (typeof input.setRawMode === 'function') {
      input.setRawMode(true);
    }

    let value = '';

    const cleanup = (): void => {
      input.off('data', onData);
      if (typeof input.setRawMode === 'function') {
        input.setRawMode(wasRaw);
      }
    };

    const onData = (chunk: Buffer | string): void => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');

      for (const char of text) {
        if (char === '\n' || char === '\r' || char === '\u0004') {
          cleanup();
          output.write('\n');
          resolve(value);
          return;
        }

        if (char === '\u0003') {
          cleanup();
          output.write('\n');
          reject(new Error('Interrupted'));
          return;
        }

        if (char === '\u007f' || char === '\b') {
          value = value.slice(0, -1);
          continue;
        }

        if (char < ' ' && char !== '\t') {
          continue;
        }

        value += char;
      }
    };

    input.on('data', onData);
  });
}

void main().catch((error: unknown) => {
  Logger.error(formatUnexpectedBootstrapFailure(error), undefined, CLI_CONTEXT);
  process.exitCode = ADMIN_BOOTSTRAP_EXIT_FAILURE;
});
