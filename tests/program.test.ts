/**
 * Command lines run in-process through buildProgram(): what each prints, where,
 * and the exit code. Parsing and the shared runner are covered here; what the
 * commands do is covered in their own files.
 */

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Stack } from '@haverstack/core';
import { LocalAdapter } from '@haverstack/adapter-local';
import type { Command } from 'commander';
import type { Environment } from '../src/environment.js';
import { buildProgram } from '../src/program/index.js';
import { withTempEnv, type TempEnv } from './helpers.js';

const TYPE_ID = 'com.example/note@1';
const RECORD_ID = '000000000aaa';

let temp: TempEnv;
let environment: Environment;

beforeEach(async () => {
  temp = await withTempEnv();
  environment = {
    // A copy: what a run reads must come from here, not from the process.
    env: {
      HOME: temp.dir,
      XDG_CONFIG_HOME: join(temp.dir, 'config'),
      XDG_STATE_HOME: join(temp.dir, 'state'),
      XDG_DATA_HOME: join(temp.dir, 'data'),
      HAVERSTACK_STACK: 'stack.db',
    },
    cwd: temp.dir,
    interactive: false,
    helpWidth: 80,
  };
  const stack = await Stack.open(
    await LocalAdapter.open({
      path: join(temp.dir, 'stack.db'),
      create: 'exclusive',
      ownerEntityId: 'did:key:zOwner',
    }),
  );
  await stack.defineType({ id: TYPE_ID, name: 'Note', schema: { title: { kind: 'string' } } });
  await stack.create(TYPE_ID, { title: 'First' }, { id: RECORD_ID });
  await stack.close();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await temp.cleanup();
});

async function run(...args: string[]) {
  let stdout = '';
  let stderr = '';
  const program = buildProgram(
    (chunk) => (stdout += chunk),
    (chunk) => (stderr += chunk),
    environment,
  );
  const exitCode = await program.run(args);
  return { stdout, stderr, exitCode };
}

const banner = () => `→ ${join(temp.dir, 'stack.db')}  [unscoped]\n`;

const HELP: Record<string, string> = {
  '': `Usage: hstack [options] [command]

Type-agnostic editing tool for a Haverstack stack

Options:
  -V, --version            output the version number
  -s, --stack <target>     stack to operate on: a path, a profile name, or a URL
  -h, --help               display help for command

Commands:
  stack                    Manage stack profiles
  types [options]          List the types registered in the stack
  ls [options] [typeId]    List records; loops the cursor to exhaustion
  show [options] <id>      Print a record as front matter + body
  versions [options] <id>  Show a record’s version history
  new [options] <typeId>   Scaffold a new record and open it in your editor
  edit [options] <id>      Open an existing record in your editor
  status                   List edits in progress
  commit [options] [id]    Validate an edited record and write it back
  discard [options] [id]   Throw away an edit in progress
  rm [options] <id>        Soft-delete a record (or --hard to purge)
  restore <id>             Undo a soft delete
  tag                      Add or remove a tag
  link                     Add or remove a relationship association
  perm                     Add, remove, or list record permissions (read/write,
                           per target)
  grant                    Add, remove, or list type-level grants
  attach                   Attach a file outside an edit session
  help [command]           display help for command
`,
  stack: `Usage: hstack stack [options] [command]

Manage stack profiles

Options:
  -h, --help            display help for command

Commands:
  add [options] <name>  Add a profile: --url <server> (generates an identity) or
                        --path <file.db>
  ls                    List profiles; * marks the default
  use <name>            Set the default profile
  rm <name>             Remove a profile (its key file is left in place)
  help [command]        display help for command
`,
  'stack add': `Usage: hstack stack add [options] <name>

Add a profile: --url <server> (generates an identity) or --path <file.db>

Options:
  --url <url>             server stack base URL
  --path <path>           local stack .db file
  --expected-owner <did>  refuse a server reporting a different owner
  -h, --help              display help for command
`,
  'stack ls': `Usage: hstack stack ls [options]

List profiles; * marks the default

Options:
  -h, --help  display help for command
`,
  'stack use': `Usage: hstack stack use [options] <name>

Set the default profile

Options:
  -h, --help  display help for command
`,
  'stack rm': `Usage: hstack stack rm [options] <name>

Remove a profile (its key file is left in place)

Options:
  -h, --help  display help for command
`,
  types: `Usage: hstack types [options] [command]

List the types registered in the stack

Options:
  --json                   output raw JSON
  -h, --help               display help for command

Commands:
  show [options] <typeId>  Print a type's schema
  define <schemaFile>      Register (or additively extend) a type from a schema
                           file
`,
  'types show': `Usage: hstack types show [options] <typeId>

Print a type's schema

Options:
  --json      output raw JSON
  -h, --help  display help for command
`,
  'types define': `Usage: hstack types define [options] <schemaFile>

Register (or additively extend) a type from a schema file

Options:
  -h, --help  display help for command
`,
  ls: `Usage: hstack ls [options] [typeId]

List records; loops the cursor to exhaustion

Options:
  --base <baseId>  match every version of a type family
  --parent <id>    only children of this record
  --root           only records with no parent
  --tag <label>    require this tag (repeatable) (default: [])
  --limit <n>      stop after N records
  --json           output raw JSON
  -h, --help       display help for command
`,
  show: `Usage: hstack show [options] <id>

Print a record as front matter + body

Options:
  --history   also list version history
  --json      output raw JSON
  -h, --help  display help for command
`,
  versions: `Usage: hstack versions [options] <id>

Show a record’s version history

Options:
  --json      output raw JSON
  -h, --help  display help for command
`,
  new: `Usage: hstack new [options] <typeId>

Scaffold a new record and open it in your editor

Options:
  --id <id>       pin the record id instead of minting one
  --parent <id>   set the parent record
  --body <field>  which text field is the body
  --minimal       scaffold required fields only
  -c, --commit    wait for the editor, then commit
  --wait          wait for the editor to exit before returning (no auto-commit)
  --no-wait       never wait, even for a terminal editor (e.g. when scripting
                  hstack)
  --explorer      also open a file manager on the working directory
  -h, --help      display help for command
`,
  edit: `Usage: hstack edit [options] <id>

Open an existing record in your editor

Options:
  -c, --commit  wait for the editor, then commit
  --wait        wait for the editor to exit before returning (no auto-commit)
  --no-wait     never wait, even for a terminal editor (e.g. when scripting
                hstack)
  --explorer    also open a file manager on the working directory
  -h, --help    display help for command
`,
  status: `Usage: hstack status [options]

List edits in progress

Options:
  -h, --help  display help for command
`,
  commit: `Usage: hstack commit [options] [id]

Validate an edited record and write it back

Options:
  --force     skip the optimistic-concurrency check (last writer wins)
  -h, --help  display help for command
`,
  discard: `Usage: hstack discard [options] [id]

Throw away an edit in progress

Options:
  --stale     discard every stale edit for this stack
  -h, --help  display help for command
`,
  rm: `Usage: hstack rm [options] <id>

Soft-delete a record (or --hard to purge)

Options:
  --hard      purge permanently (owner only on a server)
  -h, --help  display help for command
`,
  restore: `Usage: hstack restore [options] <id>

Undo a soft delete

Options:
  -h, --help  display help for command
`,
  tag: `Usage: hstack tag [options] [command]

Add or remove a tag

Options:
  -h, --help        display help for command

Commands:
  add <id> <label>  Tag a record
  rm <id> <label>   Untag a record
  help [command]    display help for command
`,
  'tag add': `Usage: hstack tag add [options] <id> <label>

Tag a record

Options:
  -h, --help  display help for command
`,
  'tag rm': `Usage: hstack tag rm [options] <id> <label>

Untag a record

Options:
  -h, --help  display help for command
`,
  link: `Usage: hstack link [options] [command]

Add or remove a relationship association

Options:
  -h, --help          display help for command

Commands:
  add [options] <id>  Link a record to a target
  rm [options] <id>   Remove a link (the same --to it was added with)
  help [command]      display help for command
`,
  'link add': `Usage: hstack link add [options] <id>

Link a record to a target

Options:
  --label <label>  the relationship label
  --to <target>    what to link to (<did> | record:<id>[@<stackUrl>] |
                   external:<ns>/<id>)
  -h, --help       display help for command
`,
  'link rm': `Usage: hstack link rm [options] <id>

Remove a link (the same --to it was added with)

Options:
  --label <label>  the relationship label
  --to <target>    what to link to (<did> | record:<id>[@<stackUrl>] |
                   external:<ns>/<id>)
  -h, --help       display help for command
`,
  perm: `Usage: hstack perm [options] [command]

Add, remove, or list record permissions (read/write, per target)

Options:
  -h, --help          display help for command

Commands:
  add [options] <id>  Grant record-level access
  rm [options] <id>   Withdraw record-level access — no --read/--write withdraws
                      all of it
  ls [options] <id>   List who reaches a record, in --to’s own grammar
  help [command]      display help for command
`,
  'perm add': `Usage: hstack perm add [options] <id>

Grant record-level access

Options:
  --to <target>  who reaches it (anyone | <did> | group:<id>/<member|admin>)
  --read         the read bit
  --write        the write bit (core refuses a writer who cannot read)
  -h, --help     display help for command
`,
  'perm rm': `Usage: hstack perm rm [options] <id>

Withdraw record-level access — no --read/--write withdraws all of it

Options:
  --to <target>  who reaches it (anyone | <did> | group:<id>/<member|admin>)
  --read         the read bit
  --write        the write bit (core refuses a writer who cannot read)
  -h, --help     display help for command
`,
  'perm ls': `Usage: hstack perm ls [options] <id>

List who reaches a record, in --to’s own grammar

Options:
  --json      output raw JSON
  -h, --help  display help for command
`,
  grant: `Usage: hstack grant [options] [command]

Add, remove, or list type-level grants

Options:
  -h, --help                           display help for command

Commands:
  add [options] <baseId> <actions...>  Grant create/read/update/delete on a type
                                       family (base id, no @version)
  rm [options] <baseId> <actions...>   Revoke actions granted on a type family
                                       (base id, no @version)
  ls [options]                         List grants — narrow by --type and/or
                                       --to
  help [command]                       display help for command
`,
  'grant add': `Usage: hstack grant add [options] <baseId> <actions...>

Grant create/read/update/delete on a type family (base id, no @version)

Options:
  --to <target>  who to grant (authenticated | <did> |
                 group:<id>/<member|admin>)
  -h, --help     display help for command
`,
  'grant rm': `Usage: hstack grant rm [options] <baseId> <actions...>

Revoke actions granted on a type family (base id, no @version)

Options:
  --to <target>  whose grant to withdraw (authenticated | <did> |
                 group:<id>/<member|admin>)
  -h, --help     display help for command
`,
  'grant ls': `Usage: hstack grant ls [options]

List grants — narrow by --type and/or --to

Options:
  --type <baseId>  only this type family (base id, no @version)
  --to <target>    only this target (group:<id>/any widens over roles)
  -h, --help       display help for command
`,
  attach: `Usage: hstack attach [options] [command]

Attach a file outside an edit session

Options:
  -h, --help          display help for command

Commands:
  add [options] <id>  Attach a file, uploading it
  rm [options] <id>   Detach a file (the fileId from \`hstack show --json\`)
  help [command]      display help for command
`,
  'attach add': `Usage: hstack attach add [options] <id>

Attach a file, uploading it

Options:
  --label <label>  the attachment label (e.g. "embed", "avatar")
  --file <path>    the file to upload
  -h, --help       display help for command
`,
  'attach rm': `Usage: hstack attach rm [options] <id>

Detach a file (the fileId from \`hstack show --json\`)

Options:
  --label <label>     the attachment label
  --file-id <sha256>  the attachment’s fileId
  -h, --help          display help for command
`,
};

describe('a command line', () => {
  it('prints a read on stdout and the banner on stderr', async () => {
    expect(await run('ls', TYPE_ID)).toEqual({
      stdout: `ID            SUMMARY\n${RECORD_ID}  First\n`,
      stderr: banner(),
      exitCode: 0,
    });
  });

  it('carries out a write and says what it did', async () => {
    expect(await run('tag', 'add', RECORD_ID, 'starred')).toEqual({
      stdout: `${RECORD_ID} is tagged "starred".\n`,
      stderr: banner(),
      exitCode: 0,
    });
    expect((await run('ls', '--tag', 'starred')).stdout).toContain(RECORD_ID);
  });

  it('prints the data of a read under --json', async () => {
    const { stdout, exitCode } = await run('ls', '--json');

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject([{ id: RECORD_ID, content: { title: 'First' } }]);
    expect(stdout).toBe(`${JSON.stringify(JSON.parse(stdout), null, 2)}\n`);
  });

  it.each([
    [['show', RECORD_ID, '--json'], { id: RECORD_ID }],
    [['show', RECORD_ID, '--history', '--json'], { record: { id: RECORD_ID }, versions: [] }],
    [['versions', RECORD_ID, '--json'], []],
    [['perm', 'ls', RECORD_ID, '--json'], []],
  ])('prints %j as JSON', async (args, expected) => {
    expect(JSON.parse((await run(...args)).stdout)).toMatchObject(expected);
  });

  it('prints types as JSON under --json', async () => {
    const parsed = JSON.parse((await run('types', '--json')).stdout);
    expect(parsed.map((t: { id: string }) => t.id)).toContain(TYPE_ID);
  });

  // Commander gives a --json that follows `types show` to the parent, which
  // has the same flag, so `show` never sees it. Pinned as it is until the
  // command surface changes it.
  it('prints a single type as text even under --json', async () => {
    const plain = await run('types', 'show', TYPE_ID);
    expect(await run('types', 'show', TYPE_ID, '--json')).toEqual(plain);
    expect(() => JSON.parse(plain.stdout)).toThrow();
  });

  it('ends a usage error with exit code 1, before opening anything', async () => {
    const close = vi.spyOn(Stack.prototype, 'close');

    expect(await run('ls', '--limit', '0')).toEqual({
      stdout: '',
      stderr: "error: option '--limit <n>' argument '0' is invalid. expected a positive integer\n",
      exitCode: 1,
    });
    expect(close).not.toHaveBeenCalled();
  });

  it('ends a failing command with its message and exit code 1, the stack closed', async () => {
    const close = vi.spyOn(Stack.prototype, 'close');

    expect(await run('show', 'nope')).toEqual({
      stdout: '',
      stderr: `${banner()}No record "nope".\n`,
      exitCode: 1,
    });
    expect(close).toHaveBeenCalledOnce();
  });

  it('ends with exit code 1 when the command reports its own failure', async () => {
    const { stdout } = await run('new', TYPE_ID);
    await writeFile(stdout.trim().split('\n').at(-1)!.trim(), 'not a record\n');
    const close = vi.spyOn(Stack.prototype, 'close');
    const committed = await run('commit');

    expect(committed.exitCode).toBe(1);
    expect(committed.stdout).toContain('run `hstack commit` again.');
    expect(committed.stderr).toBe(banner());
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('the exit callback', () => {
  const exits = async (...args: string[]) => {
    const exit = vi.fn();
    const discard = () => {};
    await buildProgram(discard, discard, environment).run(args, exit);
    return exit.mock.calls;
  };

  it.each([
    [['--help'], 0],
    [['--version'], 0],
    [['ls', '--help'], 0],
    [['bogus'], 1],
    [['stack'], 1],
  ])('is called when commander ends %j', async (args, code) => {
    expect(await exits(...args)).toEqual([[code]]);
  });

  it.each([[['ls']], [['show', 'nope']]])('is left alone after %j runs', async (args) => {
    expect(await exits(...args)).toEqual([]);
  });
});

describe('the environment given to a program', () => {
  it('resolves a relative path against its working directory', async () => {
    await writeFile(join(temp.dir, 'note.txt'), 'hello');

    expect(
      await run('attach', 'add', RECORD_ID, '--label', 'doc', '--file', 'note.txt'),
    ).toMatchObject({ exitCode: 0 });
    await run('stack', 'add', 'here', '--path', 'stack.db');
    expect((await run('stack', 'ls')).stdout).toContain(join(temp.dir, 'stack.db'));
  });
});

describe('help', () => {
  const paths = (command: Command, prefix: string[] = []): string[] => [
    prefix.join(' '),
    ...command.commands.flatMap((sub) => paths(sub, [...prefix, sub.name()])),
  ];

  it('is pinned for the program and every subcommand', () => {
    const { command } = buildProgram(
      () => {},
      () => {},
    );
    expect(paths(command).sort()).toEqual(Object.keys(HELP).sort());
  });

  it.each(Object.keys(HELP))('of "%s"', async (path) => {
    expect(await run(...path.split(' ').filter(Boolean), '--help')).toEqual({
      stdout: HELP[path],
      stderr: '',
      exitCode: 0,
    });
  });
});
