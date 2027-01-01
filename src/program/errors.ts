/**
 * The one mapping from a failed command line to what is printed and the
 * exit code it ends with.
 */

import { CommanderError } from 'commander';

/** For a thrown error, and for a command that reports its own failure. */
export const FAILURE_EXIT_CODE = 1;

export type Failure = {
  /** For stderr; null where commander has already printed it. */
  message: string | null;
  exitCode: number;
};

export function describeFailure(err: unknown): Failure {
  // Help and --version arrive here too, with exit code 0.
  if (err instanceof CommanderError) return { message: null, exitCode: err.exitCode };
  return {
    message: err instanceof Error ? err.message : String(err),
    exitCode: FAILURE_EXIT_CODE,
  };
}
