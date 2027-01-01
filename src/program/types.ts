/** `hstack types` — registration; the behaviour is in ../commands/types.ts. */

import type { Command } from 'commander';
import { listTypes, showType, typesDefine } from '../commands/types.js';
import type { Runner } from './runner.js';

export function registerTypes(program: Command, runner: Runner): void {
  const types = program
    .command('types')
    .description('List the types registered in the stack')
    .option('--json', 'output raw JSON')
    .action(function (this: Command) {
      return runner.stack(this, ({ stack }) => listTypes(stack));
    });

  types
    .command('show <typeId>')
    .description("Print a type's schema")
    .option('--json', 'output raw JSON')
    .action(function (this: Command, typeId: string) {
      return runner.stack(this, ({ stack }) => showType(stack, typeId));
    });

  types
    .command('define <schemaFile>')
    .description('Register (or additively extend) a type from a schema file')
    .action(function (this: Command, schemaFile: string) {
      return runner.stack(this, ({ stack }) => typesDefine(stack, schemaFile));
    });
}
