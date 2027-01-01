/**
 * `hstack new | edit | status | commit | discard` — registration, and the
 * editor launching around ../commands/edit.ts.
 */

import type { Command } from 'commander';
import {
  commitEdit,
  discardEdit,
  editRecord,
  editStatus,
  newRecord,
  type StartResult,
} from '../commands/edit.js';
import { loadConfig } from '../config.js';
import {
  isInteractiveTerminal,
  isTuiEditorCommand,
  launchEditor,
  launchExplorer,
  NoEditorError,
  resolveEditorCommand,
} from '../edit/editor.js';
import type { OpenedStack } from '../openStack.js';
import type { Outcome, Runner } from './runner.js';

type EditorFlags = { commit?: boolean; wait?: boolean; explorer?: boolean };

/** Launch the editor for a just-started edit, or (with `-c`) drive the commit inline. */
async function afterStart(
  runner: Runner,
  opened: OpenedStack,
  started: StartResult,
  opts: EditorFlags,
): Promise<Outcome> {
  for (const w of started.warnings) runner.note(`  ! ${w}`);
  if (opts.commit && opts.wait === false) {
    throw new Error('--no-wait contradicts -c/--commit, which always waits for the editor.');
  }
  const config = await loadConfig();
  const editor = resolveEditorCommand(config);
  const explorer = config.explorer || opts.explorer;

  if (opts.commit) {
    if (!editor) throw new NoEditorError();
    // Before the editor, which blocks: opened after, a file manager would
    // only ever appear once you'd already closed the thing you wanted it
    // open alongside.
    if (explorer) launchExplorer(started.dir);
    launchEditor(editor, started.file, true);
    return commitEdit(opened.stack, opened.target, started.recordId, {});
  }

  if (!editor) {
    return {
      data: started,
      text: `No editor configured. Edit this file, then run \`hstack commit\`:\n  ${started.file}`,
    };
  }

  // A terminal editor (nano, vim, ...) can't do anything without a real
  // controlling terminal, so it only gets one by default when this process
  // has one itself — a script or agent driving hstack as a subprocess
  // never does, and must ask for --wait explicitly to get it anyway.
  const wait = opts.wait ?? (isInteractiveTerminal() && isTuiEditorCommand(editor));
  if (explorer) launchExplorer(started.dir);
  launchEditor(editor, started.file, wait);
  return {
    data: started,
    text: wait
      ? `Done editing ${started.recordId}. Run \`hstack commit\` when ready.\n  ${started.file}`
      : `Editing ${started.recordId}. Run \`hstack commit\` when done.\n  ${started.file}`,
  };
}

type NewFlags = EditorFlags & {
  id?: string;
  parent?: string;
  body?: string;
  minimal?: boolean;
};

export function registerEditing(program: Command, runner: Runner): void {
  program
    .command('new <typeId>')
    .description('Scaffold a new record and open it in your editor')
    .option('--id <id>', 'pin the record id instead of minting one')
    .option('--parent <id>', 'set the parent record')
    .option('--body <field>', 'which text field is the body')
    .option('--minimal', 'scaffold required fields only')
    .option('-c, --commit', 'wait for the editor, then commit')
    .option('--wait', 'wait for the editor to exit before returning (no auto-commit)')
    .option('--no-wait', 'never wait, even for a terminal editor (e.g. when scripting hstack)')
    .option('--explorer', 'also open a file manager on the working directory')
    .action(function (this: Command, typeId: string, opts: NewFlags) {
      return runner.stack(this, async (opened) => {
        const { data } = await newRecord(opened.stack, opened.target, typeId, {
          id: opts.id,
          parent: opts.parent,
          body: opts.body,
          minimal: opts.minimal,
        });
        return afterStart(runner, opened, data, opts);
      });
    });

  program
    .command('edit <id>')
    .description('Open an existing record in your editor')
    .option('-c, --commit', 'wait for the editor, then commit')
    .option('--wait', 'wait for the editor to exit before returning (no auto-commit)')
    .option('--no-wait', 'never wait, even for a terminal editor (e.g. when scripting hstack)')
    .option('--explorer', 'also open a file manager on the working directory')
    .action(function (this: Command, id: string, opts: EditorFlags) {
      return runner.stack(this, async (opened) => {
        const { data } = await editRecord(opened.stack, opened.target, id);
        return afterStart(runner, opened, data, opts);
      });
    });

  program
    .command('status')
    .description('List edits in progress')
    .action(function (this: Command) {
      return runner.stack(this, ({ target }) => editStatus(target));
    });

  program
    .command('commit [id]')
    .description('Validate an edited record and write it back')
    .option('--force', 'skip the optimistic-concurrency check (last writer wins)')
    .action(function (this: Command, id: string | undefined, opts: { force?: boolean }) {
      return runner.stack(this, async ({ stack, target }) => {
        const result = await commitEdit(stack, target, id, { force: opts.force });
        if (result.data.status !== 'rejected') return result;
        const { dir } = result.data;
        const editor = resolveEditorCommand(await loadConfig());
        if (!editor) return result;
        return { ...result, afterPrint: () => launchEditor(editor, `${dir}/record.md`, false) };
      });
    });

  program
    .command('discard [id]')
    .description('Throw away an edit in progress')
    .option('--stale', 'discard every stale edit for this stack')
    .action(function (this: Command, id: string | undefined, opts: { stale?: boolean }) {
      return runner.stack(this, ({ target }) => discardEdit(target, id, { stale: opts.stale }));
    });
}
