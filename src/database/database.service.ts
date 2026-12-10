import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import type { AppConfig } from '../config/env.validation';
import {
  DATABASE_POOL_MAX,
  DATABASE_POOL_SHUTDOWN_TIMEOUT_SECONDS,
} from '../constants/database.constants';
import { DATABASE_POOL_CLOSING_MESSAGE } from '../constants/messages.constants';
import { PinoLogger } from 'nestjs-pino';
import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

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

  async onModuleDestroy(): Promise<void> {
    this.logger.info(DATABASE_POOL_CLOSING_MESSAGE);
    await this.sql.end({ timeout: DATABASE_POOL_SHUTDOWN_TIMEOUT_SECONDS });
  }
}
