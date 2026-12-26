import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { DatabaseService } from '../database/database.service';
import { seedDonationCatalogOptions } from '../database/seeds/donation-catalog-options.seed';
import {
  classifyUnexpectedBootstrapError,
  createCloseOnce,
  resolveBootstrapNodeEnv,
} from './admin-bootstrap.support';
import { SeedDonationCatalogModule } from './seed-donation-catalog.module';

const CLI_CONTEXT = 'SeedDonationCatalog';
const EXIT_FAILURE = 1;
const EXIT_CANCELLED = 2;
const EXIT_VALIDATION = 3;

async function main(): Promise<void> {
  let nodeEnv: ReturnType<typeof resolveBootstrapNodeEnv>;
  try {
    nodeEnv = resolveBootstrapNodeEnv(process.env.NODE_ENV);
  } catch (error: unknown) {
    Logger.error(
      error instanceof Error ? error.message : 'Invalid NODE_ENV',
      undefined,
      CLI_CONTEXT,
    );
    process.exitCode = EXIT_VALIDATION;
    return;
  }

  process.env.NODE_ENV = nodeEnv;
  Logger.log(`Selected environment: ${nodeEnv}`, CLI_CONTEXT);

  if (nodeEnv === 'qa' || nodeEnv === 'production') {
    if (!(await confirmSensitiveEnvironment(nodeEnv))) {
      Logger.warn('Seed cancelled by operator.', CLI_CONTEXT);
      process.exitCode = EXIT_CANCELLED;
      return;
    }
  }

  const app = await NestFactory.createApplicationContext(
    SeedDonationCatalogModule,
    { logger: ['error', 'warn', 'log'] },
  );
  const closeApp = createCloseOnce(() => app.close());

  try {
    const result = await seedDonationCatalogOptions(
      app.get(DatabaseService).db,
    );
    Logger.log(
      `Donation catalog seeded: inserted=${result.inserted} updated=${result.updated} unchanged=${result.unchanged}`,
      CLI_CONTEXT,
    );
  } catch (error: unknown) {
    Logger.error(
      `Donation catalog seed failed (${classifyUnexpectedBootstrapError(error)})`,
      undefined,
      CLI_CONTEXT,
    );
    process.exitCode = EXIT_FAILURE;
  } finally {
    await closeApp();
  }
}

async function confirmSensitiveEnvironment(nodeEnv: string): Promise<boolean> {
  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question(
      `Type "yes" to seed donation catalog options into ${nodeEnv}: `,
    );
    return answer.trim().toLowerCase() === 'yes';
  } finally {
    rl.close();
  }
}

void main().catch((error: unknown) => {
  Logger.error(
    `Donation catalog seed failed (${classifyUnexpectedBootstrapError(error)})`,
    undefined,
    CLI_CONTEXT,
  );
  process.exitCode = EXIT_FAILURE;
});
