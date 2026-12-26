import { dirname } from 'node:path';
import * as ts from 'typescript';
import type {
  Database,
  DatabaseExecutor,
  DatabaseTransaction,
} from '../database.service';
import { MembershipRepository } from './membership.repository';
import { OrganizationRepository } from './organization.repository';

/**
 * Compile-time contract; never called. An unused `@ts-expect-error` is itself
 * a type error, so this fails if a lock method starts accepting the global
 * connection.
 */
function executorContract(db: Database, tx: DatabaseTransaction): void {
  const organizations = new OrganizationRepository();
  const memberships = new MembershipRepository();

  void organizations.findById(db, 'organization-id');
  void organizations.findById(tx, 'organization-id');
  void memberships.findActive(db, 'user-id', 'organization-id');
  void memberships.findActive(tx, 'user-id', 'organization-id');

  void organizations.lockById(tx, 'organization-id');
  void memberships.lockActive(tx, 'user-id', 'organization-id');

  // @ts-expect-error lock methods run only inside a transaction
  void organizations.lockById(db, 'organization-id');
  // @ts-expect-error lock methods run only inside a transaction
  void memberships.lockActive(db, 'user-id', 'organization-id');

  const executors: DatabaseExecutor[] = [db, tx];
  void executors;
}

/**
 * ts-jest does not type-check here (`isolatedModules`), so the contract is
 * checked by running the compiler on this file with the project tsconfig.
 */
function typeErrorsIn(file: string): string[] {
  const configPath = ts.findConfigFile(
    __dirname,
    (path) => ts.sys.fileExists(path),
    'tsconfig.json',
  );
  if (configPath === undefined) {
    throw new Error('tsconfig.json not found.');
  }
  const read = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path));
  if (read.error !== undefined) {
    throw new Error(`Cannot read ${configPath}: ${messageOf(read.error)}`);
  }
  const { options, errors } = ts.parseJsonConfigFileContent(
    read.config,
    ts.sys,
    dirname(configPath),
  );
  if (errors.length > 0) {
    throw new Error(
      `Cannot parse ${configPath}: ${errors.map(messageOf).join('; ')}`,
    );
  }
  const program = ts.createProgram([file], {
    ...options,
    noEmit: true,
    incremental: false,
  });
  return ts
    .getPreEmitDiagnostics(program, program.getSourceFile(file))
    .map(messageOf);
}

function messageOf(diagnostic: ts.Diagnostic): string {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
}

describe('repository executor types', () => {
  it('accepts both executors for reads and only a transaction for locks', () => {
    expect(executorContract).toBeInstanceOf(Function);
    expect(typeErrorsIn(__filename)).toEqual([]);
  }, 60_000);
});
