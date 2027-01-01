/**
 * Building the `hstack` program. Each area registers its own commands; this
 * file owns the global options and where output, errors and the exit code go.
 * See docs/design.md § Command surface.
 */

import { readFileSync } from 'node:fs';
import { Command, CommanderError } from 'commander';
import { processEnvironment, withEnvironment, type Environment } from '../environment.js';
import { registerAccess } from './access.js';
import { registerAssociations } from './associations.js';
import { registerAttach } from './attach.js';
import { registerEditing } from './edit.js';
import { describeFailure } from './errors.js';
import { registerDeletion, registerReading } from './records.js';
import { createRunner, type Streams } from './runner.js';
import { registerStack } from './stack.js';
import { registerTypes } from './types.js';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export type Program = {
  command: Command;
  /**
   * Run one command line (without `node` and the script) and return its exit
   * code. Build a new program for each: commander keeps parsed options.
   * `exit` is called when commander itself ends the run (help, --version, a
   * usage error), for a caller that has to stop there and then.
   */
  run: (args: string[], exit?: (code: number) => void) => Promise<number>;
};

export function buildProgram(
  out: Streams['out'],
  err: Streams['err'],
  environment: Environment = processEnvironment,
): Program {
  let exitCode = 0;
  const runner = createRunner({ out, err }, (code) => (exitCode = code));

  // Set before any command is added: subcommands copy these as they're made.
  const program = new Command().exitOverride().configureOutput({
    writeOut: out,
    writeErr: err,
  });
  const { helpWidth } = environment;
  if (helpWidth !== undefined) {
    program.configureOutput({
      getOutHelpWidth: () => helpWidth,
      getErrHelpWidth: () => helpWidth,
    });
  }

  program
    .name('hstack')
    .description('Type-agnostic editing tool for a Haverstack stack')
    .version(pkg.version)
    .option('-s, --stack <target>', 'stack to operate on: a path, a profile name, or a URL');

  // Registration order is the order help lists the commands in.
  registerStack(program, runner);
  registerTypes(program, runner);
  registerReading(program, runner);
  registerEditing(program, runner);
  registerDeletion(program, runner);
  registerAssociations(program, runner);
  registerAccess(program, runner);
  registerAttach(program, runner);

  return {
    command: program,
    run: (args, exit) =>
      withEnvironment(environment, async () => {
        exitCode = 0;
        try {
          await program.parseAsync(args, { from: 'user' });
        } catch (error) {
          const failure = describeFailure(error);
          if (failure.message !== null) err(`${failure.message}\n`);
          exitCode = failure.exitCode;
          if (error instanceof CommanderError) exit?.(exitCode);
        }
        return exitCode;
      }),
  };
}
