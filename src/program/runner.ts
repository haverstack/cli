/**
 * The path every command takes: open the stack if it needs one, print the
 * banner, run, print the result, and close the stack however that went.
 */

import type { Command } from 'commander';
import { formatBanner } from '../banner.js';
import { openStack, type OpenedStack } from '../openStack.js';
import type { CommandResult } from '../util.js';
import { FAILURE_EXIT_CODE } from './errors.js';

export type Streams = {
  out: (chunk: string) => void;
  err: (chunk: string) => void;
};

export type Outcome = CommandResult & {
  /** Runs once the result is printed, with the stack still open. */
  afterPrint?: () => void;
};

export type Runner = {
  /** A line on stderr, outside the result. */
  note: (text: string) => void;
  /** Run a command that touches no stack. */
  local: (command: Command, run: () => Promise<Outcome>) => Promise<void>;
  /** Run a command against the stack named by `--stack`, env or default. */
  stack: (command: Command, run: (opened: OpenedStack) => Promise<Outcome>) => Promise<void>;
};

export function createRunner(streams: Streams, setExitCode: (code: number) => void): Runner {
  const note = (text: string) => streams.err(`${text}\n`);

  async function emit(command: Command, run: () => Promise<Outcome>): Promise<void> {
    const result = await run();
    // The command's own options only: a parent's --json isn't the child's.
    const { json } = command.opts<{ json?: boolean }>();
    streams.out(`${json ? JSON.stringify(result.data, null, 2) : result.text}\n`);
    result.afterPrint?.();
    if (result.failed) setExitCode(FAILURE_EXIT_CODE);
  }

  return {
    note,
    local: emit,
    async stack(command, run) {
      const { stack: target } = command.optsWithGlobals<{ stack?: string }>();
      const opened = await openStack({ target });
      try {
        note(formatBanner(opened));
        await emit(command, () => run(opened));
      } finally {
        await opened.close();
      }
    },
  };
}
