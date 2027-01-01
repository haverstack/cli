/** `hstack attach` — registration; the behaviour is in ../commands/attach.ts. */

import type { Command } from 'commander';
import { attachAdd, attachRemove } from '../commands/attach.js';
import type { Runner } from './runner.js';

export function registerAttach(program: Command, runner: Runner): void {
  const attach = program.command('attach').description('Attach a file outside an edit session');

  attach
    .command('add <id>')
    .description('Attach a file, uploading it')
    .requiredOption('--label <label>', 'the attachment label (e.g. "embed", "avatar")')
    .requiredOption('--file <path>', 'the file to upload')
    .action(function (this: Command, id: string, opts: { label: string; file: string }) {
      return runner.stack(this, ({ stack }) => attachAdd(stack, id, opts.label, opts.file));
    });

  attach
    .command('rm <id>')
    .description('Detach a file (the fileId from `hstack show --json`)')
    .requiredOption('--label <label>', 'the attachment label')
    .requiredOption('--file-id <sha256>', 'the attachment’s fileId')
    .action(function (this: Command, id: string, opts: { label: string; fileId: string }) {
      return runner.stack(this, ({ stack }) => attachRemove(stack, id, opts.label, opts.fileId));
    });
}
