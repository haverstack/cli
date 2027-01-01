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

const exitCode = await program.run(process.argv.slice(2));
if (exitCode !== 0) process.exitCode = exitCode;
