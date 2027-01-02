import { readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acquireEdit,
  EditInProgressError,
  editDir,
  editRoot,
  listEdits,
  readEditFile,
  releaseEdit,
  RESERVED_WORKING_FILES,
  resolveEdit,
  writeLock,
  type LockData,
} from '../src/edit/lock.js';
import { withTempEnv, type TempEnv } from './helpers.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  return { ...real, rename: vi.fn(real.rename), writeFile: vi.fn(real.writeFile) };
});

let env: TempEnv;
beforeEach(async () => {
  env = await withTempEnv();
});
afterEach(() => env.cleanup());

const STACK = 'file:///tmp/some.db';

const lock = (recordId: string, over: Partial<LockData> = {}): LockData => ({
  recordId,
  typeId: 'com.example/note@1',
  mode: 'edit',
  bodyField: 'text',
  startedAt: new Date().toISOString(),
  stack: STACK,
  ...over,
});

describe('acquireEdit', () => {
  it('creates a per-record working directory namespaced by a hash of the stack', async () => {
    const dir = await acquireEdit(STACK, lock('rec1'), '---\ntype: x\n---\n');
    expect(dir).toBe(editDir(STACK, 'rec1'));
    expect(dir.startsWith(editRoot(STACK))).toBe(true);
    expect(await readEditFile(dir)).toContain('type: x');
  });

  it('refuses a second acquire while an edit is live', async () => {
    await acquireEdit(STACK, lock('rec1'), 'body');
    await expect(acquireEdit(STACK, lock('rec1'), 'body')).rejects.toBeInstanceOf(
      EditInProgressError,
    );
  });

  it('reclaims a stale lock (working file gone)', async () => {
    const dir = await acquireEdit(STACK, lock('rec1'), 'body');
    await rm(join(dir, 'record.md'));
    // the lock json remains but the edit is stale -> acquire succeeds
    await expect(acquireEdit(STACK, lock('rec1'), 'fresh')).resolves.toBe(dir);
    expect(await readEditFile(dir)).toBe('fresh');
  });

  it('keeps edits for different records side by side', async () => {
    await acquireEdit(STACK, lock('a'), 'A');
    await acquireEdit(STACK, lock('b'), 'B');
    expect((await listEdits(STACK)).map((e) => e.recordId).sort()).toEqual(['a', 'b']);
  });
});

describe('listEdits', () => {
  it('is empty for an unknown stack and marks stale edits', async () => {
    expect(await listEdits('nope')).toEqual([]);
    const dir = await acquireEdit(STACK, lock('r'), 'x');
    expect((await listEdits(STACK))[0].stale).toBe(false);
    await rm(join(dir, 'record.md'));
    expect((await listEdits(STACK))[0]).toMatchObject({
      stale: true,
      staleReason: 'working file is gone',
    });
  });
});

describe('resolveEdit', () => {
  it('returns the only edit, the named edit, or an informative error', async () => {
    await expect(resolveEdit(STACK)).rejects.toThrow(/No edit in progress/);
    await acquireEdit(STACK, lock('solo'), 'x');
    expect((await resolveEdit(STACK)).recordId).toBe('solo');

    await acquireEdit(STACK, lock('other'), 'y');
    await expect(resolveEdit(STACK)).rejects.toThrow(/Several edits are open/);
    expect((await resolveEdit(STACK, 'other')).recordId).toBe('other');
    await expect(resolveEdit(STACK, 'ghost')).rejects.toThrow(/No edit in progress for "ghost"/);
  });
});

describe('releaseEdit', () => {
  it('removes the working directory', async () => {
    const dir = await acquireEdit(STACK, lock('r'), 'x');
    await releaseEdit(dir);
    expect(await listEdits(STACK)).toEqual([]);
  });
});

describe('writeLock', () => {
  const TEMP = '.hstack-lock.json.tmp';
  const downloaded = ['a'.repeat(64)];

  it('writes a reserved temporary file and renames it over the lock', async () => {
    const dir = await acquireEdit(STACK, lock('r'), 'x');
    await writeLock(dir, lock('r', { downloaded }));

    expect(RESERVED_WORKING_FILES).toContain(TEMP);
    expect(rename).toHaveBeenLastCalledWith(join(dir, TEMP), join(dir, '.hstack-lock.json'));
    expect((await resolveEdit(STACK, 'r')).data.downloaded).toEqual(downloaded);
    expect(await readdir(dir)).not.toContain(TEMP);
  });

  it.each([
    [
      'the write stops part-way',
      async () => {
        const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
        vi.mocked(writeFile).mockImplementationOnce(async (path) => {
          await real.writeFile(path, '{"recordId":');
          throw new Error('no space left on device');
        });
      },
    ],
    [
      'the rename fails',
      async () => {
        vi.mocked(rename).mockRejectedValueOnce(new Error('no space left on device'));
      },
    ],
  ])('keeps the previous lock and no temporary file when %s', async (_, fail) => {
    const dir = await acquireEdit(STACK, lock('r', { downloaded: [] }), 'x');
    await fail();

    await expect(writeLock(dir, lock('r', { downloaded }))).rejects.toThrow('no space left');

    expect((await resolveEdit(STACK, 'r')).data.downloaded).toEqual([]);
    expect(await readdir(dir)).not.toContain(TEMP);
  });
});
