import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, open, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Stack } from '@haverstack/core';
import { MemoryAdapter } from '@haverstack/core/testing';
import {
  attachmentFilenames,
  downloadEmbeds,
  reconcileAttachments,
} from '../src/edit/attachments.js';

let stack: Stack;
let id: string;
let dir: string;

beforeEach(async () => {
  stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: 'did:key:zOwner' }));
  await stack.defineType({
    id: 'com.example/note@1',
    name: 'Note',
    schema: { title: { kind: 'string' } },
  });
  id = (await stack.create('com.example/note@1', { title: 'A' })).id;
  dir = await mkdtemp(join(tmpdir(), 'hstack-attach-'));
});

afterEach(() => rm(dir, { recursive: true, force: true }));

const attach = (recordId: string, ref: { fileId: string; attachmentRecordId?: string }) =>
  stack.editAssociations(recordId, [
    { op: 'add', association: { kind: 'attachment', label: 'embed', ...ref } },
  ]);

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

const reconcile = (from: string, downloaded: string[] = []) =>
  reconcileAttachments(stack, id, from, downloaded);

const embedded = async () =>
  ((await stack.get(id))?.associations ?? []).flatMap((a) =>
    a.kind === 'attachment' ? [a.fileId] : [],
  );

const detachCommand = (fileId: string) =>
  `hstack attach rm ${id} --label embed --file-id ${fileId}`;

async function embed(bytes: string, filename?: string) {
  const attachment = await stack.putAttachment(new TextEncoder().encode(bytes), {
    mimeType: 'text/plain',
    filename,
  });
  await attach(id, { fileId: attachment.content.fileId });
  return attachment.content.fileId;
}

describe('downloadEmbeds', () => {
  it('is a no-op with no embed attachments', async () => {
    expect(await downloadEmbeds(stack, id, dir)).toEqual({ downloaded: [], warnings: [] });
    expect(await readdir(dir)).toEqual([]);
  });

  it('writes each embed under its recorded filename', async () => {
    await embed('hello', 'notes.txt');
    const { warnings } = await downloadEmbeds(stack, id, dir);
    expect(warnings).toEqual([]);
    expect(await readFile(join(dir, 'notes.txt'), 'utf8')).toBe('hello');
  });

  it('falls back to a fileId-derived name with no recorded filename', async () => {
    const fileId = await embed('hi');
    await downloadEmbeds(stack, id, dir);
    expect(await readdir(dir)).toEqual([`${fileId.slice(0, 12)}.bin`]);
  });

  it('disambiguates two embeds sharing a filename', async () => {
    await embed('one', 'a.txt');
    await embed('two', 'a.txt');
    await downloadEmbeds(stack, id, dir);
    expect((await readdir(dir)).sort()).toEqual(['a (2).txt', 'a.txt']);
  });

  it("resolves a shared fileId's filename per-record via attachmentRecordId, not globally-earliest", async () => {
    // Two records reference byte-identical content, each uploaded under its
    // own filename — the exact scenario attachmentRecordId exists to fix.
    const otherId = (await stack.create('com.example/note@1', { title: 'B' })).id;
    const bytes = new TextEncoder().encode('identical bytes');

    const first = await stack.putAttachment(bytes, {
      mimeType: 'text/plain',
      filename: 'first.txt',
    });
    await attach(id, { fileId: first.content.fileId, attachmentRecordId: first.id });

    const second = await stack.putAttachment(bytes, {
      mimeType: 'text/plain',
      filename: 'second.txt',
    });
    await attach(otherId, { fileId: second.content.fileId, attachmentRecordId: second.id });
    expect(first.content.fileId).toBe(second.content.fileId); // same content, same fileId

    const otherDir = await mkdtemp(join(tmpdir(), 'hstack-attach-'));
    try {
      await downloadEmbeds(stack, id, dir);
      await downloadEmbeds(stack, otherId, otherDir);
      expect(await readdir(dir)).toEqual(['first.txt']);
      expect(await readdir(otherDir)).toEqual(['second.txt']);
    } finally {
      await rm(otherDir, { recursive: true, force: true });
    }
  });
});

describe('downloadEmbeds failures', () => {
  afterEach(() => vi.restoreAllMocks());

  /** Make the next write through a file handle stop half-way, as on a full disk. */
  async function failNextWrite() {
    const handle = await open(join(dir, 'probe'), 'w');
    const proto = Object.getPrototypeOf(handle) as typeof handle;
    await handle.close();
    await rm(join(dir, 'probe'));
    vi.spyOn(proto, 'writeFile').mockImplementationOnce(async function (this: typeof handle, data) {
      await this.write((data as Uint8Array).subarray(0, 3));
      throw new Error('no space left on device');
    });
  }

  it('leaves no partial file and does not report the fileId as downloaded', async () => {
    const failed = await embed('first file', 'notes.txt');
    const ok = await embed('second file', 'other.txt');
    await writeFile(join(dir, 'notes.txt'), 'already there');
    await failNextWrite();

    const { downloaded, warnings } = await downloadEmbeds(stack, id, dir);

    expect(downloaded).toEqual([ok]);
    expect((await readdir(dir)).sort()).toEqual(['notes.txt', 'other.txt']);
    expect(await readFile(join(dir, 'notes.txt'), 'utf8')).toBe('already there');
    expect(warnings).toEqual([expect.stringContaining('no space left on device')]);
    expect(warnings[0]).toContain(failed.slice(0, 12));
  });

  it('treats bytes that do not hash to the fileId as a failed download', async () => {
    const fileId = await embed('genuine', 'notes.txt');
    vi.spyOn(stack, 'getAttachment').mockResolvedValueOnce(new TextEncoder().encode('tampered'));

    const { downloaded, warnings } = await downloadEmbeds(stack, id, dir);

    expect(downloaded).toEqual([]);
    expect(await readdir(dir)).toEqual([]);
    expect(warnings).toEqual([expect.stringContaining('does not match its fileId')]);
    expect(warnings[0]).toContain(fileId.slice(0, 12));
  });

  it('says the attachment stays and how to detach it', async () => {
    const fileId = await embed('hello', 'notes.txt');
    vi.spyOn(stack, 'getAttachment').mockRejectedValueOnce(new Error('connection lost'));

    const { warnings } = await downloadEmbeds(stack, id, dir);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('connection lost');
    expect(warnings[0]).toContain('It stays attached to the record');
    expect(warnings[0]).toContain(detachCommand(fileId));
  });
});

describe('downloadEmbeds with untrusted filenames', () => {
  let work: string;

  beforeEach(async () => {
    work = join(dir, 'work');
    await mkdir(work);
    await writeFile(join(work, 'record.md'), 'the record');
    await writeFile(join(work, '.hstack-lock.json'), 'the lock');
  });

  const fallback = (fileId: string) => `${fileId.slice(0, 12)}.bin`;

  /** The downloaded files by name, with their contents. */
  async function downloaded() {
    const names = (await readdir(work)).filter(
      (n) => n !== 'record.md' && n !== '.hstack-lock.json',
    );
    const entries = names.map(async (n) => [n, await readFile(join(work, n), 'utf8')]);
    return Object.fromEntries(await Promise.all(entries)) as Record<string, string>;
  }

  it('writes only directly inside the working directory', async () => {
    await embed('up', '../up.txt');
    await embed('absolute', join(dir, 'absolute.txt'));
    await embed('backslash', '..\\..\\backslash.txt');
    await embed('nested', 'a/b/nested.txt');
    await embed('drive', 'C:\\Users\\drive.txt');

    expect((await downloadEmbeds(stack, id, work)).warnings).toEqual([]);
    expect(await downloaded()).toEqual({
      'up.txt': 'up',
      'absolute.txt': 'absolute',
      'backslash.txt': 'backslash',
      'nested.txt': 'nested',
      'drive.txt': 'drive',
    });
    expect(await readdir(dir)).toEqual(['work']);
  });

  it('never replaces the record or the lock file, in any letter case', async () => {
    const names = [
      'record.md',
      'RECORD.MD',
      '.hstack-lock.json',
      '.HStack-Lock.JSON',
      '.hstack-lock.json.tmp',
      '../Record.md',
      'record.md. ',
      'record.md::$DATA',
      'rec\u0000ord.md',
    ];
    const expected: Record<string, string> = {};
    for (const [i, name] of names.entries()) {
      const fileId = await embed(`file ${i}`, name);
      // A stream suffix stops being one, so the name is no longer reserved.
      expected[name.includes(':') ? 'record.md__$DATA' : fallback(fileId)] = `file ${i}`;
    }

    expect((await downloadEmbeds(stack, id, work)).warnings).toEqual([]);
    expect(await downloaded()).toEqual(expected);
    expect(await readFile(join(work, 'record.md'), 'utf8')).toBe('the record');
    expect(await readFile(join(work, '.hstack-lock.json'), 'utf8')).toBe('the lock');
  });

  it('gives each empty, dot-only or control-character name its own file', async () => {
    const names = ['', '   ', '.', '..', '...', 'trailing/', '\u0001\u001f\u007f'];
    const expected: Record<string, string> = {};
    for (const [i, name] of names.entries()) {
      expected[fallback(await embed(`file ${i}`, name))] = `file ${i}`;
    }
    await embed('cleaned', 'no\ntes\u0000.txt');
    expected['notes.txt'] = 'cleaned';

    expect((await downloadEmbeds(stack, id, work)).warnings).toEqual([]);
    expect(await downloaded()).toEqual(expected);
  });

  it('keeps names differing only in case apart', async () => {
    await embed('upper', 'Photo.png');
    await embed('lower', 'photo.png');

    await downloadEmbeds(stack, id, work);
    const files = await downloaded();
    expect(Object.values(files).sort()).toEqual(['lower', 'upper']);
    expect(new Set(Object.keys(files).map((n) => n.toLowerCase())).size).toBe(2);
  });

  it('returns no name that Windows would read as another file', async () => {
    await embed('plain', 'a.txt');
    await embed('dotted', 'a.txt.');
    await embed('spaced', 'a.txt ');
    await embed('stream', 'a.txt:hidden');
    await embed('cut', `${'n'.repeat(199)}.${'x'.repeat(300)}`);

    expect((await downloadEmbeds(stack, id, work)).warnings).toEqual([]);
    expect(await downloaded()).toEqual({
      'a.txt': 'plain',
      'a (2).txt': 'dotted',
      'a (3).txt': 'spaced',
      'a.txt_hidden': 'stream',
      ['n'.repeat(199)]: 'cut',
    });
  });

  it('replaces characters and device names that Windows cannot store as files', async () => {
    await embed('marks', 'a<b>c"d|e?f*.txt');
    const expected: Record<string, string> = { 'a_b_c_d_e_f_.txt': 'marks' };
    for (const [i, name] of ['NUL', 'con.txt', 'Com1 .log', 'LPT¹.a.b'].entries()) {
      expected[fallback(await embed(`device ${i}`, name))] = `device ${i}`;
    }
    await embed('not a device', 'console.txt');
    expected['console.txt'] = 'not a device';

    expect((await downloadEmbeds(stack, id, work)).warnings).toEqual([]);
    expect(await downloaded()).toEqual(expected);
  });

  it('checks the name that shortening leaves, not only the stored one', async () => {
    const padded = (start: string) => `${start}${' '.repeat(250)}x`;
    const expected: Record<string, string> = {};
    for (const [i, start] of ['', 'record.md', 'nul'].entries()) {
      expected[fallback(await embed(`file ${i}`, padded(start)))] = `file ${i}`;
    }

    expect((await downloadEmbeds(stack, id, work)).warnings).toEqual([]);
    expect(await downloaded()).toEqual(expected);
    expect(await readFile(join(work, 'record.md'), 'utf8')).toBe('the record');
  });

  it('never writes over or through a file already there', async () => {
    const outside = join(dir, 'outside.txt');
    await writeFile(outside, 'outside');
    await symlink(outside, join(work, 'link.txt'));
    await writeFile(join(work, 'notes.txt'), 'kept');
    await embed('linked', 'link.txt');
    await embed('noted', 'notes.txt');

    expect((await downloadEmbeds(stack, id, work)).warnings).toEqual([]);
    expect(await readFile(outside, 'utf8')).toBe('outside');
    expect(await readFile(join(work, 'notes.txt'), 'utf8')).toBe('kept');
    expect(await readFile(join(work, 'link (2).txt'), 'utf8')).toBe('linked');
    expect(await readFile(join(work, 'notes (2).txt'), 'utf8')).toBe('noted');
  });

  it('shortens a name too long for a file system, keeping the extension', async () => {
    await embed('one', `${'é'.repeat(300)}.txt`);
    await embed('two', `${'é'.repeat(300)}.txt`);
    await embed('three', `a.${'x'.repeat(300)}`);

    expect((await downloadEmbeds(stack, id, work)).warnings).toEqual([]);
    const names = Object.keys(await downloaded());
    expect(names).toHaveLength(3);
    expect(names.filter((n) => n.endsWith('.txt'))).toHaveLength(2);
    for (const n of names) expect(Buffer.byteLength(n)).toBeLessThanOrEqual(255);
  });

  it('leaves the embeds as they were when renamed files are committed', async () => {
    await embed('up', '../up.txt');
    await embed('reserved', 'record.md');
    await embed('upper', 'A.txt');
    await embed('lower', 'a.txt');
    await embed('long', `${'n'.repeat(300)}.txt`);
    const before = await stack.get(id);

    await downloadEmbeds(stack, id, work);
    expect((await reconcile(work)).warnings).toEqual([]);

    const after = await stack.get(id);
    expect(after?.version).toBe(before?.version);
    expect(after?.associations).toEqual(before?.associations);
  });
});

describe('reconcileAttachments', () => {
  it('uploads and embeds a new file, inferring its mime type', async () => {
    await writeFile(join(dir, 'photo.png'), 'fake-bytes');
    const { warnings } = await reconcile(dir);
    expect(warnings).toEqual([]);

    const record = await stack.get(id);
    const embeds = (record?.associations ?? []).filter((a) => a.kind === 'attachment');
    expect(embeds).toHaveLength(1);
    if (embeds[0].kind !== 'attachment') throw new Error('unreachable');
    const [meta] = await stack.getAttachmentRecords(embeds[0].fileId);
    expect(meta.content).toMatchObject({ mimeType: 'image/png', filename: 'photo.png' });
    // Names *this* record's own upload, not just the shared fileId.
    expect(embeds[0].attachmentRecordId).toBe(meta.id);
  });

  it('is a content-addressed no-op for a file already embedded, changed name aside', async () => {
    await writeFile(join(dir, 'a.txt'), 'same content');
    await reconcile(dir);
    const versionAfterFirst = (await stack.get(id))!.version;

    await reconcile(dir); // nothing changed
    expect((await stack.get(id))!.version).toBe(versionAfterFirst);
  });

  it('dissociates an embed whose file was removed from the directory', async () => {
    await writeFile(join(dir, 'a.txt'), 'content');
    await reconcile(dir);
    expect((await stack.get(id))!.associations).toHaveLength(1);

    await rm(join(dir, 'a.txt'));
    await reconcile(dir, [sha256('content')]);
    expect((await stack.get(id))!.associations ?? []).toEqual([]);
  });

  it('leaves an unrelated (non-embed) association alone', async () => {
    await stack.editAssociations(id, [{ op: 'add', association: { kind: 'tag', label: 'keep' } }]);
    await writeFile(join(dir, 'a.txt'), 'content');
    await reconcile(dir);
    const record = await stack.get(id);
    expect(record?.associations).toEqual(expect.arrayContaining([{ kind: 'tag', label: 'keep' }]));
    expect(record?.associations).toHaveLength(2);
  });

  it('detaches nothing when a file cannot be read, and says what it kept', async () => {
    const removed = await embed('removed', 'removed.txt');
    // A directory entry that is not a plain file (readFile on it fails).
    await mkdir(join(dir, 'a-directory'));

    const { detached, warnings } = await reconcile(dir, [removed]);

    expect(detached).toEqual([]);
    expect(await embedded()).toEqual([removed]);
    expect(warnings).toEqual([
      expect.stringContaining('could not read "a-directory"'),
      expect.stringContaining(detachCommand(removed)),
    ]);
    expect(warnings[1]).toContain('no file that could be read holds it');
  });

  it('detaches nothing when the directory cannot be listed', async () => {
    const kept = await embed('kept', 'kept.txt');

    const { detached, warnings } = await reconcile(join(dir, 'missing'), [kept]);

    expect(detached).toEqual([]);
    expect(await embedded()).toEqual([kept]);
    expect(warnings).toEqual([expect.stringContaining('could not list the working directory')]);
  });

  it('keeps the old attachment when its replacement fails to upload', async () => {
    const old = await embed('old', 'a.txt');
    await writeFile(join(dir, 'a.txt'), 'new');
    vi.spyOn(stack, 'putAttachment').mockRejectedValueOnce(new Error('connection lost'));

    const { attached, detached, warnings } = await reconcile(dir, [old]);

    expect({ attached, detached }).toEqual({ attached: [], detached: [] });
    expect(await embedded()).toEqual([old]);
    expect(warnings).toEqual([
      expect.stringContaining('could not attach "a.txt": connection lost'),
      expect.stringContaining(detachCommand(old)),
    ]);
  });

  it('adds no kept-attachment warning when a failure keeps nothing', async () => {
    const present = await embed('present', 'present.txt');
    await writeFile(join(dir, 'present.txt'), 'present');
    await mkdir(join(dir, 'a-directory'));

    const { warnings } = await reconcile(dir, [present]);

    expect(warnings).toEqual([expect.stringContaining('a-directory')]);
  });
});

describe('attachmentFilenames', () => {
  it('resolves each association to its own upload, not the fileId-wide earliest', async () => {
    const otherId = (await stack.create('com.example/note@1', { title: 'B' })).id;
    const bytes = new TextEncoder().encode('identical bytes');

    const first = await stack.putAttachment(bytes, {
      mimeType: 'text/plain',
      filename: 'first.txt',
    });
    const firstAssoc = await attach(id, {
      fileId: first.content.fileId,
      attachmentRecordId: first.id,
    });
    const second = await stack.putAttachment(bytes, {
      mimeType: 'text/plain',
      filename: 'second.txt',
    });
    const secondAssoc = await attach(otherId, {
      fileId: second.content.fileId,
      attachmentRecordId: second.id,
    });

    const names1 = await attachmentFilenames(stack, firstAssoc.associations);
    const names2 = await attachmentFilenames(stack, secondAssoc.associations);
    expect(names1.get(firstAssoc.associations![0])).toBe('first.txt');
    expect(names2.get(secondAssoc.associations![0])).toBe('second.txt');
  });

  it('omits an entry it cannot resolve a filename for, rather than throwing', async () => {
    const record = await attach(id, { fileId: 'f'.repeat(64) }); // no upload behind it
    const names = await attachmentFilenames(stack, record.associations);
    expect(names.size).toBe(0);
  });
});
