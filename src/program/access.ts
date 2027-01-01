/** `hstack perm | grant` — registration; the behaviour is in ../commands/access.ts. */

import type { Command } from 'commander';
import type { GrantAction } from '@haverstack/core';
import {
  grantAdd,
  grantList,
  grantRemove,
  permAdd,
  permList,
  permRemove,
} from '../commands/access.js';
import type { Runner } from './runner.js';

const PERM_TARGETS = 'anyone | <did> | group:<id>/<member|admin>';
const GRANT_TARGETS = 'authenticated | <did> | group:<id>/<member|admin>';

function permOptions(cmd: Command) {
  return cmd
    .requiredOption('--to <target>', `who reaches it (${PERM_TARGETS})`)
    .option('--read', 'the read bit')
    .option('--write', 'the write bit (core refuses a writer who cannot read)');
}

type PermFlags = { to: string; read?: boolean; write?: boolean };

export function registerAccess(program: Command, runner: Runner): void {
  const perm = program
    .command('perm')
    .description('Add, remove, or list record permissions (read/write, per target)');

  permOptions(perm.command('add <id>'))
    .description('Grant record-level access')
    .action(function (this: Command, id: string, opts: PermFlags) {
      return runner.stack(this, ({ stack }) =>
        permAdd(stack, id, opts.to, Boolean(opts.read), Boolean(opts.write)),
      );
    });

  permOptions(perm.command('rm <id>'))
    .description('Withdraw record-level access — no --read/--write withdraws all of it')
    .action(function (this: Command, id: string, opts: PermFlags) {
      return runner.stack(this, ({ stack }) =>
        permRemove(stack, id, opts.to, Boolean(opts.read), Boolean(opts.write)),
      );
    });

  perm
    .command('ls <id>')
    .description('List who reaches a record, in --to’s own grammar')
    .option('--json', 'output raw JSON')
    .action(function (this: Command, id: string) {
      return runner.stack(this, ({ stack }) => permList(stack, id));
    });

  const grant = program.command('grant').description('Add, remove, or list type-level grants');

  grant
    .command('add <baseId> <actions...>')
    .description('Grant create/read/update/delete on a type family (base id, no @version)')
    .requiredOption('--to <target>', `who to grant (${GRANT_TARGETS})`)
    .action(function (this: Command, baseId: string, actions: string[], opts: { to: string }) {
      return runner.stack(this, ({ stack }) =>
        grantAdd(stack, baseId, opts.to, actions as GrantAction[]),
      );
    });

  grant
    .command('rm <baseId> <actions...>')
    .description('Revoke actions granted on a type family (base id, no @version)')
    .requiredOption('--to <target>', `whose grant to withdraw (${GRANT_TARGETS})`)
    .action(function (this: Command, baseId: string, actions: string[], opts: { to: string }) {
      return runner.stack(this, ({ stack }) =>
        grantRemove(stack, baseId, opts.to, actions as GrantAction[]),
      );
    });

  grant
    .command('ls')
    .description('List grants — narrow by --type and/or --to')
    .option('--type <baseId>', 'only this type family (base id, no @version)')
    .option('--to <target>', `only this target (group:<id>/any widens over roles)`)
    .action(function (this: Command, opts: { type?: string; to?: string }) {
      return runner.stack(this, ({ stack }) => grantList(stack, opts.type, opts.to));
    });
}
