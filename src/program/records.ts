/**
 * `hstack ls | show | versions | rm | restore` — registration; the behaviour
 * is in ../commands/records.ts.
 */

import { InvalidArgumentError, type Command } from 'commander';
import {
  listRecords,
  recordVersions,
  removeRecord,
  restoreRecord,
  showRecord,
} from '../commands/records.js';
import type { Runner } from './runner.js';

function positiveInt(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new InvalidArgumentError('expected a positive integer');
  return n;
}

const collect = (value: string, prev: string[]): string[] => [...prev, value];

type ListFlags = {
  base?: string;
  parent?: string;
  root?: boolean;
  tag: string[];
  limit?: number;
};

export function registerReading(program: Command, runner: Runner): void {
  program
    .command('ls [typeId]')
    .description('List records; loops the cursor to exhaustion')
    .option('--base <baseId>', 'match every version of a type family')
    .option('--parent <id>', 'only children of this record')
    .option('--root', 'only records with no parent')
    .option('--tag <label>', 'require this tag (repeatable)', collect, [])
    .option('--limit <n>', 'stop after N records', positiveInt)
    .option('--json', 'output raw JSON')
    .action(function (this: Command, typeId: string | undefined, opts: ListFlags) {
      return runner.stack(this, ({ stack }) =>
        listRecords(stack, {
          typeId,
          base: opts.base,
          parent: opts.parent,
          root: opts.root,
          tags: opts.tag,
          limit: opts.limit,
        }),
      );
    });

  program
    .command('show <id>')
    .description('Print a record as front matter + body')
    .option('--history', 'also list version history')
    .option('--json', 'output raw JSON')
    .action(function (this: Command, id: string, opts: { history?: boolean; json?: boolean }) {
      return runner.stack(this, ({ stack }) =>
        showRecord(stack, id, { history: opts.history, dataOnly: opts.json }),
      );
    });

  program
    .command('versions <id>')
    .description('Show a record’s version history')
    .option('--json', 'output raw JSON')
    .action(function (this: Command, id: string) {
      return runner.stack(this, ({ stack }) => recordVersions(stack, id));
    });
}

export function registerDeletion(program: Command, runner: Runner): void {
  program
    .command('rm <id>')
    .description('Soft-delete a record (or --hard to purge)')
    .option('--hard', 'purge permanently (owner only on a server)')
    .action(function (this: Command, id: string, opts: { hard?: boolean }) {
      return runner.stack(this, ({ stack }) => removeRecord(stack, id, Boolean(opts.hard)));
    });

  program
    .command('restore <id>')
    .description('Undo a soft delete')
    .action(function (this: Command, id: string) {
      return runner.stack(this, ({ stack }) => restoreRecord(stack, id));
    });
}
