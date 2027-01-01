import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Stack } from '@haverstack/core';
import { MemoryAdapter } from '@haverstack/core/testing';
import {
  grantAdd,
  grantList,
  grantRemove,
  permAdd,
  permList,
  permRemove,
} from '../src/commands/access.js';

let stack: Stack;
let id: string;

const perms = async () => (await stack.get(id))?.permissions ?? [];

beforeEach(async () => {
  stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: 'did:key:zOwner' }));
  await stack.defineType({
    id: 'com.example/note@1',
    name: 'Note',
    schema: { title: { kind: 'string' } },
  });
  id = (await stack.create('com.example/note@1', { title: 'A' })).id;
});

describe('permAdd', () => {
  it('adds an `anyone` element, idempotently', async () => {
    await permAdd(stack, id, 'anyone', false, false);
    const second = (await permAdd(stack, id, 'anyone', false, false)).text;
    expect(await perms()).toEqual([{ kind: 'anyone', label: 'read' }]);
    expect(second).toMatch(/nothing to do/);
  });

  it('refuses a write bit on --anyone, which carries read alone', async () => {
    await expect(permAdd(stack, id, 'anyone', false, true)).rejects.toThrow(
      /`anyone` carries read only/,
    );
  });

  it('requires --read or --write for a grantee target', async () => {
    await expect(permAdd(stack, id, 'did:key:z1', false, false)).rejects.toThrow(
      /Nothing to grant/,
    );
  });

  it('adds one element per bit, and adding the second keeps the first', async () => {
    await permAdd(stack, id, 'did:key:z1', true, false);
    await permAdd(stack, id, 'did:key:z1', false, true);
    expect(await perms()).toEqual([
      { kind: 'permission', label: 'read', grantee: { kind: 'entity', entityId: 'did:key:z1' } },
      { kind: 'permission', label: 'write', grantee: { kind: 'entity', entityId: 'did:key:z1' } },
    ]);
  });

  it('keys a group grantee on groupId + role, so member and admin are distinct', async () => {
    await permAdd(stack, id, 'group:g1/member', true, false);
    await permAdd(stack, id, 'group:g1/admin', true, true);
    expect(await perms()).toEqual([
      {
        kind: 'permission',
        label: 'read',
        grantee: { kind: 'group', groupId: 'g1', role: 'member' },
      },
      {
        kind: 'permission',
        label: 'read',
        grantee: { kind: 'group', groupId: 'g1', role: 'admin' },
      },
      {
        kind: 'permission',
        label: 'write',
        grantee: { kind: 'group', groupId: 'g1', role: 'admin' },
      },
    ]);
  });

  it('requires a role alongside a group — a permission names one role', async () => {
    await expect(permAdd(stack, id, 'group:g1', true, false)).rejects.toThrow(/names no role/);
  });

  it('accepts --read --write together', async () => {
    await permAdd(stack, id, 'did:key:z1', true, true);
    expect((await perms()).map((p) => p.label)).toEqual(['read', 'write']);
  });

  it('surfaces core’s own write-requires-read rule for a bare write', async () => {
    await expect(permAdd(stack, id, 'did:key:z1', false, true)).rejects.toThrow(
      /write requires read|cannot read/i,
    );
  });

  it('is a no-bump write — version and updatedAt stay put', async () => {
    const before = (await stack.get(id))!;
    await permAdd(stack, id, 'anyone', false, false);
    const after = (await stack.get(id))!;
    expect(after.version).toBe(before.version);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it('refuses a target `perm` cannot name, and an empty one', async () => {
    await expect(permAdd(stack, id, 'record:01hx', true, false)).rejects.toThrow(
      /not something `perm` can name/,
    );
    await expect(permAdd(stack, id, '', true, false)).rejects.toThrow(/cannot be empty/);
  });
});

describe('permRemove', () => {
  it('drops the `anyone` element', async () => {
    await permAdd(stack, id, 'anyone', false, false);
    const msg = (await permRemove(stack, id, 'anyone', false, false)).text;
    expect(msg).toMatch(/no longer reaches it/);
    expect(await perms()).toEqual([]);
  });

  it('withdraws one named bit, leaving the other standing', async () => {
    await permAdd(stack, id, 'did:key:z1', true, true);
    await permRemove(stack, id, 'did:key:z1', false, true);
    expect(await perms()).toEqual([
      { kind: 'permission', label: 'read', grantee: { kind: 'entity', entityId: 'did:key:z1' } },
    ]);
  });

  it('withdraws every bit when neither is named', async () => {
    await permAdd(stack, id, 'did:key:z1', true, true);
    await permRemove(stack, id, 'did:key:z1', false, false);
    expect(await perms()).toEqual([]);
  });

  it('surfaces core’s refusal to leave a writer unable to read', async () => {
    await permAdd(stack, id, 'did:key:z1', true, true);
    await expect(permRemove(stack, id, 'did:key:z1', true, false)).rejects.toThrow(/read|write/i);
  });

  it('is a no-op message when there is nothing to remove', async () => {
    const msg = (await permRemove(stack, id, 'did:key:zNobody', false, false)).text;
    expect(msg).toMatch(/nothing to do/);
  });
});

describe('one editAccess call per command', () => {
  it('moves read and write together on add and on rm', async () => {
    const spy = vi.spyOn(stack, 'editAccess');
    const element = (label: 'read' | 'write') => ({
      kind: 'permission',
      label,
      grantee: { kind: 'entity', entityId: 'did:key:z1' },
    });

    await permAdd(stack, id, 'did:key:z1', true, true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toEqual([
      { op: 'add', association: element('read') },
      { op: 'add', association: element('write') },
    ]);

    spy.mockClear();
    await permRemove(stack, id, 'did:key:z1', false, false);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toEqual([
      { op: 'remove', association: element('read') },
      { op: 'remove', association: element('write') },
    ]);
    expect(await perms()).toEqual([]);
  });
});

describe('what an access change reports', () => {
  it('names the bits a target held before and after', async () => {
    const target = { kind: 'entity', entityId: 'did:key:z1' };
    const none = { read: false, write: false };
    const both = { read: true, write: true };

    expect((await permAdd(stack, id, 'did:key:z1', true, true)).data).toEqual({
      recordId: id,
      target,
      before: none,
      after: both,
      changed: true,
    });
    expect((await permRemove(stack, id, 'did:key:z1', false, false)).data).toEqual({
      recordId: id,
      target,
      before: both,
      after: none,
      changed: true,
    });
  });

  it('names the grant added, and counts the grants withdrawn', async () => {
    const grant = {
      baseId: 'com.example/note',
      grantee: { kind: 'authenticated' },
      actions: ['create'],
    };
    const added = await grantAdd(stack, grant.baseId, 'authenticated', ['create']);
    expect(added.data).toEqual(grant);
    expect((await grantList(stack)).data).toMatchObject([grant]);

    const removed = await grantRemove(stack, grant.baseId, 'authenticated', ['create']);
    expect(removed.data).toEqual({ ...grant, revoked: 1 });
  });
});

describe('permList', () => {
  it('says so when a record is private', async () => {
    expect((await permList(stack, id)).text).toMatch(/private/);
  });

  it('lists a grantee per line, with the stored elements as data', async () => {
    await permAdd(stack, id, 'did:key:z1', true, true);
    await permAdd(stack, id, 'anyone', false, false);
    const listing = (await permList(stack, id)).text;
    expect(listing).toMatch(/TARGET\s+ACCESS/);
    expect(listing).toMatch(/anyone\s+read/);
    expect((await permList(stack, id)).data).toEqual(await perms());
  });
});

describe('grantAdd / grantRemove / grantList', () => {
  it('grants and lists a create+read-own bundle for an entity', async () => {
    await grantAdd(stack, 'com.example/note', 'did:key:zApp', ['create', 'read-own']);
    const listing = (await grantList(stack)).text;
    expect(listing).toMatch(/com\.example\/note/);
    expect(listing).toMatch(/create, read-own/);
  });

  it('supports an authenticated (default) grant', async () => {
    await grantAdd(stack, 'com.example/note', 'authenticated', ['create']);
    expect((await grantList(stack)).text).toMatch(/authenticated/);
  });

  it('names one role on a group grant, and keeps member and admin apart', async () => {
    await grantAdd(stack, 'com.example/note', 'group:g1/member', ['create']);
    await grantAdd(stack, 'com.example/note', 'group:g1/admin', ['read-any']);
    expect((await grantList(stack, undefined, 'group:g1/admin')).text).toMatch(
      /group:g1\/admin\s+read-any/,
    );
    // `group:<id>/any` is the listing-only widening.
    expect((await grantList(stack, undefined, 'group:g1/any')).text.split('\n')).toHaveLength(3);
  });

  it('requires a role alongside a group when granting', async () => {
    await expect(grantAdd(stack, 'com.example/note', 'group:g1', ['create'])).rejects.toThrow(
      /names no role/,
    );
  });

  it('refuses the listing-only `any` role on a grant', async () => {
    await expect(grantAdd(stack, 'com.example/note', 'group:g1/any', ['create'])).rejects.toThrow(
      /`any` is for `grant ls`/,
    );
  });

  it('filters the listing by base id', async () => {
    await grantAdd(stack, 'com.example/note', 'did:key:zApp', ['create']);
    await stack.defineType({
      id: 'com.example/task@1',
      name: 'Task',
      schema: { title: { kind: 'string' } },
    });
    await grantAdd(stack, 'com.example/task', 'did:key:zApp', ['create']);
    const listing = (await grantList(stack, 'com.example/task')).text;
    expect(listing).toContain('com.example/task');
    expect(listing).not.toContain('com.example/note');
  });

  it('revokes what it granted, and reports how many it withdrew', async () => {
    await grantAdd(stack, 'com.example/note', 'did:key:zApp', ['create']);
    const msg = (await grantRemove(stack, 'com.example/note', 'did:key:zApp', ['create'])).text;
    expect(msg).toMatch(/Revoked 1 grant/);
    expect((await grantList(stack)).text).toBe('No grants.');
  });

  it('says so when a revoke matches nothing', async () => {
    const msg = (await grantRemove(stack, 'com.example/note', 'did:key:zNobody', ['create'])).text;
    expect(msg).toMatch(/nothing to revoke/);
  });

  it('surfaces core’s own dependency error for a mutate action with no read companion', async () => {
    await expect(
      grantAdd(stack, 'com.example/note', 'did:key:zApp', ['update-any']),
    ).rejects.toThrow(/requires "read-any"/);
  });

  it('refuses a target `grant` cannot name', async () => {
    await expect(grantAdd(stack, 'com.example/note', 'anyone', ['create'])).rejects.toThrow(
      /not something `grant` can name/,
    );
  });

  it('shows core’s refusal of a versioned type id, and writes nothing', async () => {
    const refusal = await stack
      .grantType('com.example/note@1', { grantee: { kind: 'authenticated' }, actions: ['create'] })
      .catch((err: Error) => err.message);
    await expect(
      grantAdd(stack, 'com.example/note@1', 'authenticated', ['create']),
    ).rejects.toThrow(refusal as string);
    await expect(
      grantRemove(stack, 'com.example/note@1', 'authenticated', ['create']),
    ).rejects.toThrow(/baseId/);
    expect((await grantList(stack)).text).toBe('No grants.');
  });

  it('refuses a versioned --type rather than listing nothing', async () => {
    await expect(grantList(stack, 'com.example/note@1')).rejects.toThrow(/takes a base id/);
  });

  it('adds, lists and removes a grant on a base id', async () => {
    await grantAdd(stack, 'com.example/note', 'did:key:zApp', ['create']);
    expect((await grantList(stack, 'com.example/note')).text).toMatch(
      /com\.example\/note\s+did:key:zApp\s+create/,
    );
    await grantRemove(stack, 'com.example/note', 'did:key:zApp', ['create']);
    expect((await grantList(stack, 'com.example/note')).text).toBe('No grants.');
  });
});
