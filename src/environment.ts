/**
 * What a command may read about its surroundings: environment variables,
 * the working directory and whether a terminal is attached. Scoped to the
 * async call tree rather than passed through every signature, so concurrent
 * in-process runs each see their own. Outside a run it is the process's.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { isAbsolute, resolve } from 'node:path';

export type Environment = {
  env: NodeJS.ProcessEnv;
  cwd: string;
  /** Whether a terminal is on both ends; unset means ask the process. */
  interactive?: boolean;
  /** Column at which help wraps; unset means the terminal's own width. */
  helpWidth?: number;
};

export const processEnvironment: Environment = {
  env: process.env,
  // A getter: asking fails in a removed directory, which most commands survive.
  get cwd() {
    return process.cwd();
  },
};

const scope = new AsyncLocalStorage<Environment>();

export function withEnvironment<T>(environment: Environment, run: () => T): T {
  return scope.run(environment, run);
}

export function environment(): Environment {
  return scope.getStore() ?? processEnvironment;
}

/**
 * The working directory where it differs from the process's own, else
 * undefined: a child process and a relative path then inherit it unasked,
 * which still works in a removed directory.
 */
export function cwdOverride(): string | undefined {
  const current = environment();
  return current === processEnvironment ? undefined : current.cwd;
}

/**
 * A user-given path, ready to open. Left as typed where there is no override,
 * so a file error quotes what the user wrote.
 */
export function fromCwd(path: string): string {
  const cwd = cwdOverride();
  return cwd === undefined || isAbsolute(path) ? path : resolve(cwd, path);
}
