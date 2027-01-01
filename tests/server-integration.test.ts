/**
 * Server-path tests against a real, listening `@haverstack/server`, not a
 * mocked fetch. Every client session is the real thing: a generated did:key, a
 * profile, and `openStack()` performing the challenge-response handshake.
 *
 * `server.ctx.stack` is the unscoped `Stack` the server process holds, used to
 * set up state and to check what a command left behind. An owner session comes
 * from seeding the store with a generated identity.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newStoreSeed, type StoreSeed } from '@haverstack/core/adapter';
import { startTestServer, type TestServer } from '@haverstack/server/testing';
import { openStack, type OpenedStack } from '../src/openStack.js';
import { loadConfig, saveConfig } from '../src/config.js';
import { generateAndStoreKey } from '../src/keys.js';
import { stackAdd } from '../src/commands/stack.js';
import { newRecord, editRecord, commitEdit, discardEdit } from '../src/commands/edit.js';
import {
  recordVersions,
  removeRecord,
  restoreRecord,
  showRecord,
} from '../src/commands/records.js';
import { linkAdd, linkRemove, tagAdd, tagRemove } from '../src/commands/associations.js';
import { grantAdd, grantList, grantRemove, permAdd, permRemove } from '../src/commands/access.js';
import { readEditFile, writeEditFile } from '../src/edit/lock.js';
import { withTempEnv, type TempEnv } from './helpers.js';

const BASE_ID = 'com.example/note';
const TYPE_ID = `${BASE_ID}@1`;

let server: TestServer;
let env: TempEnv;

async function start(seed?: StoreSeed): Promise<void> {
  server = await startTestServer(seed);
  await server.ctx.stack.defineType({
    id: TYPE_ID,
    name: 'Note',
    schema: { title: { kind: 'string' }, text: { kind: 'text', required: true } },
  });
}

afterEach(async () => {
  await env.cleanup();
  await server.close();
});

/** Generates a grantee identity, saves it as a profile, and opens it for real. */
async function openAsGrantee(): Promise<OpenedStack> {
  const { did, keyRef } = await generateAndStoreKey('grantee');
  await saveConfig({
    profiles: {
      grantee: { url: server.url, did, key: keyRef, expectedOwner: server.ctx.stack.ownerEntityId },
    },
  });
  return openStack({ target: 'grantee' });
}

/** Changes the front-matter `title:` line, so commitEdit sends a real, non-empty patch. */
async function changeTitle(dir: string, to: string): Promise<void> {
  const text = await readEditFile(dir);
  await writeEditFile(dir, text.replace(/title: .*/, `title: ${to}`));
}

describe('server-path integration', () => {
  beforeEach(async () => {
    env = await withTempEnv();
    await start();
  });

  it('opens a real grantee session over the wire and reports the right mode', async () => {
    const opened = await openAsGrantee();
    try {
      expect(opened.mode).toBe('grantee');
      expect(opened.did).toBeDefined();
      expect(opened.did).not.toBe(server.ctx.stack.ownerEntityId);
    } finally {
      await opened.close();
    }
  });

  it('signs in with the key that `stack add` stored', async () => {
    await stackAdd('fresh', { url: server.url });
    const { did } = (await loadConfig()).profiles.fresh;

    const opened = await openStack({ target: 'fresh' });
    try {
      expect(opened.did).toBe(did);
      // Only a signed-in requester passes an `authenticated` grant.
      await server.ctx.stack.grantType(BASE_ID, {
        grantee: { kind: 'authenticated' },
        actions: ['create'],
      });
      const record = await opened.stack.create(TYPE_ID, { text: 'signed in' });
      expect((await server.ctx.stack.get(record.id))?.createdBy?.subjectId).toBe(did);
    } finally {
      await opened.close();
    }
  });

  it('refuses a write the grantee was only given read-any for', async () => {
    const record = await server.ctx.stack.create(TYPE_ID, {
      title: 'orig',
      text: 'owner-authored',
    });
    await server.ctx.stack.grantType(BASE_ID, {
      grantee: { kind: 'authenticated' },
      actions: ['read-any'],
    });

    const opened = await openAsGrantee();
    try {
      // Read succeeds — read-any was granted.
      expect(await opened.stack.get(record.id)).not.toBeNull();

      const { data: started } = await editRecord(opened.stack, 'grantee', record.id);
      await changeTitle(started.dir, 'changed-by-grantee');

      const outcome = await commitEdit(opened.stack, 'grantee', record.id, {});
      expect(outcome.failed).toBe(true);
      expect(outcome.text).toMatch(/requires update-own or update-any/);
      // Refused, not silently applied: the record is exactly as it was.
      expect((await server.ctx.stack.get(record.id))?.content.title).toBe('orig');
    } finally {
      await discardEdit('grantee', record.id, {}).catch(() => {});
      await opened.close();
    }
  });

  it('denies includeUnlisted to a grantee, over the real wire', async () => {
    await server.ctx.stack.create(TYPE_ID, { text: 'irrelevant' }, { unlisted: true });
    await server.ctx.stack.grantType(BASE_ID, {
      grantee: { kind: 'authenticated' },
      actions: ['read-any'],
    });

    const opened = await openAsGrantee();
    try {
      await expect(
        opened.stack.query({ filter: { typeId: TYPE_ID, includeUnlisted: true } }),
      ).rejects.toThrow(/includeUnlisted is owner-only/);
    } finally {
      await opened.close();
    }
  });

  it('reports a version conflict when the record moves under an in-progress edit', async () => {
    const record = await server.ctx.stack.create(TYPE_ID, { title: 'orig', text: 'v1' });
    await server.ctx.stack.grantType(BASE_ID, {
      grantee: { kind: 'authenticated' },
      actions: ['read-any', 'update-any'],
    });

    const opened = await openAsGrantee();
    try {
      const { data: started } = await editRecord(opened.stack, 'grantee', record.id);
      await changeTitle(started.dir, 'changed-by-grantee');

      // The record moves on before the grantee commits — same story as the
      // real world (another writer, or the owner, editing concurrently).
      await server.ctx.stack.patchContent(record.id, { text: 'v2 from elsewhere' });

      const outcome = await commitEdit(opened.stack, 'grantee', record.id, {});
      expect(outcome.failed).toBe(true);
      expect(outcome.text).toMatch(/Conflict:.*moved to v2/);
      expect(await readEditFile(started.dir)).toContain('changed-by-grantee');

      const forced = await commitEdit(opened.stack, 'grantee', record.id, { force: true });
      expect(forced.failed).toBeFalsy();
      expect((await server.ctx.stack.get(record.id))?.content.title).toBe('changed-by-grantee');
    } finally {
      await discardEdit('grantee', record.id, {}).catch(() => {});
      await opened.close();
    }
  });
});

describe('the commands as the owner, over the wire', () => {
  let opened: OpenedStack;

  beforeEach(async () => {
    env = await withTempEnv();
    const { did, keyRef } = await generateAndStoreKey('owner');
    await start(newStoreSeed({ ownerEntityId: did }));
    await saveConfig({
      profiles: { owner: { url: server.url, did, key: keyRef, expectedOwner: did } },
    });
    opened = await openStack({ target: 'owner' });
  });

  afterEach(() => opened.close());

  const onServer = (id: string) => server.ctx.stack.get(id);

  it('creates and edits a record, moving, retagging and patching it', async () => {
    const parent = await server.ctx.stack.create(TYPE_ID, { text: 'folder' });
    const { data: started } = await newRecord(opened.stack, 'owner', TYPE_ID, {});
    await writeEditFile(
      started.dir,
      `---\nid: ${started.recordId}\ntype: ${TYPE_ID}\ntags: [first]\ntitle: New\n---\nBody.\n`,
    );
    await writeFile(join(started.dir, 'doc.txt'), 'attached');
    const created = await commitEdit(opened.stack, 'owner', started.recordId, {});
    expect(created.text).toBe(`Created ${started.recordId} (${TYPE_ID}), v1.`);

    const { data: editing } = await editRecord(opened.stack, 'owner', started.recordId);
    expect(editing.warnings).toEqual([]);
    expect(await readFile(join(editing.dir, 'doc.txt'), 'utf8')).toBe('attached');
    await writeEditFile(
      editing.dir,
      (await readEditFile(editing.dir))
        .replace(/^# parentId:.*$/m, `parentId: ${parent.id}`)
        .replace('- first', '- second')
        .replace('title: New', 'title: Edited'),
    );
    const committed = await commitEdit(opened.stack, 'owner', started.recordId, {});
    expect(committed.text).toBe(`Committed ${started.recordId}, v2.`);

    const record = (await onServer(started.recordId))!;
    expect(record.parentId).toBe(parent.id);
    expect(record.content).toEqual({ title: 'Edited', text: 'Body.' });
    expect(record.associations?.map((a) => a.label).sort()).toEqual(['embed', 'second']);
    expect((await recordVersions(opened.stack, record.id)).text).toMatch(/current: v2/);
  });

  it('tags, links, shares and grants', async () => {
    const { id } = await server.ctx.stack.create(TYPE_ID, { text: 'b' });

    await tagAdd(opened.stack, id, 'starred');
    await linkAdd(opened.stack, id, 'by', 'did:key:zAlice');
    await permAdd(opened.stack, id, 'did:key:zAlice', true, true);
    expect((await onServer(id))?.permissions).toHaveLength(2);
    expect((await onServer(id))?.associations).toHaveLength(2);

    await tagRemove(opened.stack, id, 'starred');
    await linkRemove(opened.stack, id, 'by', 'did:key:zAlice');
    await permRemove(opened.stack, id, 'did:key:zAlice', false, false);
    expect((await onServer(id))?.permissions ?? []).toEqual([]);
    expect((await onServer(id))?.associations ?? []).toEqual([]);

    await expect(grantAdd(opened.stack, TYPE_ID, 'authenticated', ['create'])).rejects.toThrow(
      /baseId/,
    );
    await grantAdd(opened.stack, BASE_ID, 'authenticated', ['create']);
    expect((await grantList(opened.stack, BASE_ID)).text).toMatch(/authenticated\s+create/);
    expect((await grantRemove(opened.stack, BASE_ID, 'authenticated', ['create'])).text).toMatch(
      /Revoked 1/,
    );
  });

  it('soft-deletes, reads, refuses changes to, and restores a record', async () => {
    const { id } = await server.ctx.stack.create(TYPE_ID, { title: 'T', text: 'b' });

    await removeRecord(opened.stack, id, false);
    expect((await showRecord(opened.stack, id, {})).text).toContain('deletedAt:');
    await expect(tagAdd(opened.stack, id, 'x')).rejects.toThrow(/is deleted.*hstack restore/);
    await expect(editRecord(opened.stack, 'owner', id)).rejects.toThrow(/hstack restore/);
    expect((await restoreRecord(opened.stack, id)).text).toMatch(/Restored/);
    expect(await onServer(id)).not.toBeNull();

    expect((await removeRecord(opened.stack, id, true)).text).toMatch(/Purged/);
  });
});
