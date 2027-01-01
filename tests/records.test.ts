import { beforeEach, describe, expect, it } from 'vitest';
import { Stack } from '@haverstack/core';
import { MemoryAdapter } from '@haverstack/core/testing';
import {
  listRecords,
  recordVersions,
  removeRecord,
  restoreRecord,
  showRecord,
} from '../src/commands/records.js';
import { showType } from '../src/commands/types.js';

let stack: Stack;
let inboxId: string;
let noteId: string;

beforeEach(async () => {
  stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: 'did:key:zOwner' }));
  await stack.defineType({
    id: 'com.example/note@1',
    name: 'Note',
    schema: {
      title: { kind: 'string' },
      text: { kind: 'text', required: true },
    },
  });
  await stack.defineType({
    id: 'com.example/task@1',
    name: 'Task',
    schema: { title: { kind: 'string' } },
  });

  const inbox = await stack.create('com.example/note@1', { title: 'Inbox', text: 'root' });
  inboxId = inbox.id;
  const child = await stack.create(
    'com.example/note@1',
    { title: 'Child', text: 'nested' },
    { parentId: inbox.id },
  );
  noteId = child.id;
  await stack.editAssociations(child.id, [
    { op: 'add', association: { kind: 'tag', label: 'starred' } },
  ]);
  await stack.create('com.example/task@1', { title: 'A task' });
});

describe('listRecords', () => {
  it('lists all records with a TYPE column, id-summary rows', async () => {
    const text = (await listRecords(stack, {})).text;
    expect(text.split('\n')).toHaveLength(4); // header + 3
    expect(text).toMatch(/^ID\s+TYPE\s+SUMMARY$/m);
    expect(text).toMatch(/com\.example\/note@1\s+Inbox/);
  });

  it('drops the TYPE column when a single exact type is queried', async () => {
    const text = (await listRecords(stack, { typeId: 'com.example/note@1' })).text;
    expect(text).toMatch(/^ID\s+SUMMARY$/m);
    expect(text).not.toContain('com.example/note@1');
  });

  it('filters by parent, root, and tag', async () => {
    expect((await listRecords(stack, { parent: inboxId })).data).toMatchObject([{ id: noteId }]);
    const roots = (await listRecords(stack, { root: true })).data;
    expect(roots.every((r) => r.parentId === undefined)).toBe(true);
    const tagged = (await listRecords(stack, { tags: ['starred'] })).data;
    expect(tagged).toHaveLength(1);
  });

  it('rejects --root together with --parent', async () => {
    await expect(listRecords(stack, { root: true, parent: inboxId })).rejects.toThrow(/not both/);
  });

  it('honors --limit and reports an empty result', async () => {
    const one = (await listRecords(stack, { limit: 1 })).data;
    expect(one).toHaveLength(1);
    expect((await listRecords(stack, { typeId: 'com.example/ghost@1' })).text).toBe(
      'No matching records.',
    );
  });
});

describe('showRecord', () => {
  it('renders front matter + body and can append history', async () => {
    await stack.patchContent(noteId, { title: 'Child v2' });
    const text = (await showRecord(stack, noteId, { history: true })).text;
    expect(text).toMatch(/^---\n/);
    expect(text).toContain('tags:');
    expect(text).toMatch(/Versions\nVER\s+UPDATED/);
  });

  it('answers with the record itself, unrendered when only data is wanted', async () => {
    const { data, text } = await showRecord(stack, noteId, { dataOnly: true });
    expect(data).toMatchObject({ id: noteId });
    expect(text).toBe('');
  });

  it('errors on a missing id', async () => {
    await expect(showRecord(stack, 'nope', {})).rejects.toThrow(/No record/);
  });
});

describe('recordVersions', () => {
  it('reports "no prior versions" for an untouched record', async () => {
    // inbox was only created.
    expect((await recordVersions(stack, inboxId)).text).toMatch(/no prior versions/);
  });

  it('lists prior versions after an update', async () => {
    await stack.patchContent(inboxId, { title: 'again' });
    const text = (await recordVersions(stack, inboxId)).text;
    expect(text).toMatch(/^VER\s+UPDATED/m);
    expect(text).toMatch(/current: v2/);
  });

  it('names the principal that acted for a subject', async () => {
    await stack.patchContent(
      inboxId,
      { title: 'again' },
      { actor: { subjectId: 'did:key:zAlice', principalId: 'did:key:zApp' } },
    );
    await stack.patchContent(inboxId, { title: 'and again' });
    expect((await recordVersions(stack, inboxId)).text).toMatch(/did:key:zAlice via did:key:zApp/);
  });

  it('errors on a missing id', async () => {
    await expect(recordVersions(stack, 'nope')).rejects.toThrow(/No record/);
  });
});

describe('removeRecord / restoreRecord', () => {
  it('say what each call changed', async () => {
    const result = async (hard: boolean) => (await removeRecord(stack, noteId, hard)).data;

    expect(await result(false)).toEqual({
      recordId: noteId,
      action: 'deleted',
      referencedFileIds: [],
    });
    expect(await result(false)).toMatchObject({ action: 'none' });
    expect((await restoreRecord(stack, noteId)).data).toMatchObject({
      recordId: noteId,
      changed: true,
    });
    expect((await restoreRecord(stack, noteId)).data).toMatchObject({ changed: false });
    expect(await result(true)).toMatchObject({ action: 'purged', referencedFileIds: [] });
  });
});

describe('showType', () => {
  it('prints a schema table and a header', async () => {
    const text = (await showType(stack, 'com.example/note@1')).text;
    expect(text).toMatch(/com\.example\/note@1\s+\(Note\)/);
    expect(text).toMatch(/text\s+text\s+required/);
  });

  it('errors on an unknown type', async () => {
    await expect(showType(stack, 'com.example/ghost@9')).rejects.toThrow(/No type/);
  });
});
