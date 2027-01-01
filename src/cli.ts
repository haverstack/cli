#!/usr/bin/env node
/**
 * @haverstack/cli — the `haverstack` / `hstack` binary.
 *
 * A type-agnostic tool for editing a Haverstack stack from a terminal,
 * against a local SQLite file or a remote server. This file only connects
 * the program (./program) to the process. See docs/design.md.
 */

import { buildProgram } from './program/index.js';

const program = buildProgram(
  (chunk) => process.stdout.write(chunk),
  (chunk) => process.stderr.write(chunk),
);

// Exiting at once after help or a usage error keeps a closed pipe quiet: the
// write error has no time to surface as an unhandled 'error' event.
const exitCode = await program.run(process.argv.slice(2), (code) => process.exit(code));
if (exitCode !== 0) process.exitCode = exitCode;
