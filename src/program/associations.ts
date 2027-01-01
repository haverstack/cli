/** `hstack tag | link` — registration; the behaviour is in ../commands/associations.ts. */

import type { Command } from 'commander';
import { linkAdd, linkRemove, tagAdd, tagRemove } from '../commands/associations.js';
import type { Runner } from './runner.js';

/** Shown in --to's help, per command, so the accepted arms are on screen. */
const TARGET_HINT = '<did> | record:<id>[@<stackUrl>] | external:<ns>/<id>';

function linkOptions(cmd: Command) {
  return cmd
    .requiredOption('--label <label>', 'the relationship label')
    .requiredOption('--to <target>', `what to link to (${TARGET_HINT})`);
}

export function registerAssociations(program: Command, runner: Runner): void {
  const tag = program.command('tag').description('Add or remove a tag');

  tag
    .command('add <id> <label>')
    .description('Tag a record')
    .action(function (this: Command, id: string, label: string) {
      return runner.stack(this, ({ stack }) => tagAdd(stack, id, label));
    });

  tag
    .command('rm <id> <label>')
    .description('Untag a record')
    .action(function (this: Command, id: string, label: string) {
      return runner.stack(this, ({ stack }) => tagRemove(stack, id, label));
    });

  const link = program.command('link').description('Add or remove a relationship association');

  linkOptions(link.command('add <id>'))
    .description('Link a record to a target')
    .action(function (this: Command, id: string, opts: { label: string; to: string }) {
      return runner.stack(this, ({ stack }) => linkAdd(stack, id, opts.label, opts.to));
    });

  linkOptions(link.command('rm <id>'))
    .description('Remove a link (the same --to it was added with)')
    .action(function (this: Command, id: string, opts: { label: string; to: string }) {
      return runner.stack(this, ({ stack }) => linkRemove(stack, id, opts.label, opts.to));
    });
}
