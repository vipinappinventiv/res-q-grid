import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import type { AppConfig } from '../config/env.validation';
import {
  DATABASE_POOL_MAX,
  DATABASE_POOL_SHUTDOWN_TIMEOUT_SECONDS,
} from '../constants/database.constants';
import { HEALTH_CHECK_TIMEOUT_MS } from '../constants/health.constants';
import {
  DATABASE_PING_TIMEOUT_MESSAGE,
  DATABASE_POOL_CLOSING_MESSAGE,
} from '../constants/messages.constants';
import { PinoLogger } from 'nestjs-pino';
import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

export type DatabaseTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];

/** The global connection or an open transaction; queries run on whichever is passed. */
export type DatabaseExecutor = Database | DatabaseTransaction;

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly db: Database;
  private readonly sql: Sql;

  constructor(
    config: ConfigService<AppConfig, true>,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(DatabaseService.name);
    this.sql = postgres(config.get('DATABASE_URL', { infer: true }), {
      max: DATABASE_POOL_MAX,
    });
    this.db = drizzle(this.sql, { schema });
  }

  async ping(): Promise<void> {
    const query = this.sql`SELECT 1`;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Absorb a late cancel/reject so Promise.race does not leave an unhandled rejection.
    void query.catch(() => undefined);

    try {
      await Promise.race([
        query,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            query.cancel();
            reject(new Error(DATABASE_PING_TIMEOUT_MESSAGE));
          }, HEALTH_CHECK_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.logger.info(DATABASE_POOL_CLOSING_MESSAGE);
    await this.sql.end({ timeout: DATABASE_POOL_SHUTDOWN_TIMEOUT_SECONDS });
  }
}
