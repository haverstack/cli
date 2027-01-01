/** `hstack stack` — registration; the behaviour is in ../commands/stack.ts. */

import type { Command } from 'commander';
import { stackAdd, stackList, stackRemove, stackUse } from '../commands/stack.js';
import type { Runner } from './runner.js';

export function registerStack(program: Command, runner: Runner): void {
  const stack = program.command('stack').description('Manage stack profiles');

  stack
    .command('add <name>')
    .description('Add a profile: --url <server> (generates an identity) or --path <file.db>')
    .option('--url <url>', 'server stack base URL')
    .option('--path <path>', 'local stack .db file')
    .option('--expected-owner <did>', 'refuse a server reporting a different owner')
    .action(function (
      this: Command,
      name: string,
      opts: { url?: string; path?: string; expectedOwner?: string },
    ) {
      return runner.local(this, () => stackAdd(name, opts));
    });

  stack
    .command('ls')
    .description('List profiles; * marks the default')
    .action(function (this: Command) {
      return runner.local(this, () => stackList());
    });

  stack
    .command('use <name>')
    .description('Set the default profile')
    .action(function (this: Command, name: string) {
      return runner.local(this, () => stackUse(name));
    });

  stack
    .command('rm <name>')
    .description('Remove a profile (its key file is left in place)')
    .action(function (this: Command, name: string) {
      return runner.local(this, () => stackRemove(name));
    });
}
