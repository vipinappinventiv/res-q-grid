import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import type { AppConfig } from '../config/env.validation';
import { PinoLogger } from 'nestjs-pino';
export type Database = PostgresJsDatabase;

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
      max: 10,
    });
    this.db = drizzle(this.sql);
  }

  async onModuleDestroy(): Promise<void> {
    this.logger.info('Closing the database pool');
    await this.sql.end({ timeout: 5 });
  }
}
