/**
 * Attachments as files in the working directory — the whole media workflow
 * for an editing session: drop a file next to `record.md`, it becomes an
 * `embed` attachment on `commit`; delete one, it's dissociated. `hstack
 * edit` downloads the record's existing embeds first, so the directory is
 * a faithful starting point. Both directions are best-effort — a failure
 * is a warning, never a blocked edit or a blocked commit.
 *
 * A file can be missing for reasons other than the user deleting it, so
 * `commit` detaches an embed only if this edit downloaded it, no file holds
 * its content, and every entry in the directory was read and attached.
 * See docs/design.md § Associations — attachments both ways.
 */

import { createHash } from 'node:crypto';
import { open, readFile, readdir, rm } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import type { Association, Stack } from '@haverstack/core';
import { inferContentTypeFromFilename, resolveReferencedAttachment } from '@haverstack/core/wire';
import { RESERVED_WORKING_FILES } from './lock.js';

const EMBED_LABEL = 'embed';

// Windows opens a device, not a file, for these whatever the extension.
const DEVICE_NAME = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i;

// File systems stop at 255 bytes; the rest is room for a " (n)" suffix.
const MAX_NAME_BYTES = 200;

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function filesIn(dir: string): Promise<string[]> {
  const names = await readdir(dir);
  return names.filter((n) => !RESERVED_WORKING_FILES.includes(n));
}

function detachCommand(recordId: string, fileId: string): string {
  return `hstack attach rm ${recordId} --label ${EMBED_LABEL} --file-id ${fileId}`;
}

function embedAssociations(associations: Association[] | undefined) {
  return (associations ?? []).filter(
    (a): a is Extract<Association, { kind: 'attachment' }> =>
      a.kind === 'attachment' && a.label === EMBED_LABEL,
  );
}

/** The fileIds written to the directory in full, and what went wrong with the rest. */
export type Downloads = { downloaded: string[]; warnings: string[] };

/** Copy every `embed` attachment into `dir`. A failed one is a warning, not a throw. */
export async function downloadEmbeds(
  stack: Stack,
  recordId: string,
  dir: string,
): Promise<Downloads> {
  const record = await stack.get(recordId);
  const embeds = embedAssociations(record?.associations);

  const downloaded: string[] = [];
  const warnings: string[] = [];
  const used = new Set<string>();
  for (const assoc of embeds) {
    try {
      const bytes = await stack.getAttachment(assoc.fileId);
      if (sha256Hex(bytes) !== assoc.fileId) {
        throw new Error('the downloaded content does not match its fileId');
      }
      await writeNewFile(dir, await filenameFor(stack, assoc), bytes, used);
      downloaded.push(assoc.fileId);
    } catch (err) {
      warnings.push(
        `could not download attachment ${assoc.fileId.slice(0, 12)}…: ${(err as Error).message}. ` +
          `It stays attached to the record; to detach it: ${detachCommand(recordId, assoc.fileId)}`,
      );
    }
  }
  return { downloaded, warnings };
}

/**
 * Write under `name`, or the next numbered form of it that is free. Only the
 * file system knows every alias of a file, so an existing one is never opened.
 * A failed write removes what it created: a cut-off file would be committed.
 */
async function writeNewFile(
  dir: string,
  name: string,
  bytes: Uint8Array,
  used: Set<string>,
): Promise<void> {
  for (;;) {
    const path = join(dir, uniqueName(name, used));
    if (dirname(resolve(path)) !== resolve(dir)) {
      throw new Error(`"${name}" is not a file in the working directory`);
    }
    let file;
    try {
      file = await open(path, 'wx');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw err;
    }
    try {
      try {
        await file.writeFile(bytes);
      } finally {
        await file.close();
      }
    } catch (err) {
      await rm(path, { force: true }).catch(() => {
        throw new Error(`${(err as Error).message}; delete the partial file ${path}`);
      });
      throw err;
    }
    return;
  }
}

/** The fileIds a reconcile associated and dissociated. */
export type Reconciliation = { attached: string[]; detached: string[]; warnings: string[] };

/**
 * Reconcile `embed` attachments against the working directory: a file
 * whose content isn't already an embed is uploaded and associated; an
 * embed in `downloaded` whose content no file still holds is dissociated,
 * provided every entry was read and attached (never deletes the bytes —
 * that's `collectAttachmentGarbage()`'s job, on its own grace period).
 * Identity is content, not filename — sha256 is the fileId itself, so
 * re-committing an unchanged file is a no-op. Without `downloaded`, nothing
 * is known to have been in the directory, so nothing is detached.
 */
export async function reconcileAttachments(
  stack: Stack,
  recordId: string,
  dir: string,
  downloaded: readonly string[] | undefined,
): Promise<Reconciliation> {
  const warnings: string[] = [];
  const attached: string[] = [];
  const detached: string[] = [];
  let names: string[];
  try {
    names = await filesIn(dir);
  } catch (err) {
    warnings.push(
      `could not list the working directory, so nothing was attached or detached: ${(err as Error).message}`,
    );
    return { attached, detached, warnings };
  }

  const record = await stack.get(recordId);
  const current = new Map(embedAssociations(record?.associations).map((a) => [a.fileId, a]));

  let incomplete = false;
  const desired = new Map<string, { name: string; bytes: Uint8Array }>();
  for (const name of names) {
    try {
      const bytes = await readFile(join(dir, name));
      desired.set(sha256Hex(bytes), { name, bytes });
    } catch (err) {
      incomplete = true;
      warnings.push(`could not read "${name}": ${(err as Error).message}`);
    }
  }

  for (const [fileId, { name, bytes }] of desired) {
    if (current.has(fileId)) continue; // unchanged — content-addressed skip
    try {
      const mimeType = inferContentTypeFromFilename(name) ?? 'application/octet-stream';
      const uploaded = await stack.putAttachment(bytes, { mimeType, filename: name });
      await stack.editAssociations(recordId, [
        {
          op: 'add',
          association: {
            kind: 'attachment',
            label: EMBED_LABEL,
            fileId,
            attachmentRecordId: uploaded.id,
          },
        },
      ]);
      attached.push(fileId);
    } catch (err) {
      incomplete = true;
      warnings.push(`could not attach "${name}": ${(err as Error).message}`);
    }
  }

  for (const fileId of current.keys()) {
    if (desired.has(fileId)) continue;
    const kept = (why: string) =>
      `left ${fileId.slice(0, 12)}… attached, though no file holds it: ${why}. ` +
      `To detach it: ${detachCommand(recordId, fileId)}`;
    if (!downloaded) {
      warnings.push(kept('this edit has no list of what it downloaded'));
    } else if (!downloaded.includes(fileId)) {
      continue; // never in the directory, so not something the user removed
    } else if (incomplete) {
      warnings.push(kept('not every file could be read and attached'));
    } else {
      try {
        await stack.editAssociations(recordId, [
          { op: 'remove', association: { kind: 'attachment', label: EMBED_LABEL, fileId } },
        ]);
        detached.push(fileId);
      } catch (err) {
        warnings.push(`could not detach ${fileId.slice(0, 12)}…: ${(err as Error).message}`);
      }
    }
  }

  return { attached, detached, warnings };
}

async function filenameFor(
  stack: Stack,
  assoc: Extract<Association, { kind: 'attachment' }>,
): Promise<string> {
  const records = await stack.getAttachmentRecords(assoc.fileId);
  const resolved = resolveReferencedAttachment(records, {
    attachmentRecordId: assoc.attachmentRecordId,
  });
  return safeName(resolved?.content.filename, assoc.fileId);
}

/** Comparison key for file systems that ignore case or Unicode normalization. */
function foldName(name: string): string {
  return name.normalize('NFC').toUpperCase().toLowerCase();
}

/** A stored filename comes from whoever uploaded it, so it is never used as a path. */
function safeName(stored: unknown, fileId: string): string {
  const fallback = `${fileId.slice(0, 12)}.bin`;
  if (typeof stored !== 'string') return fallback;
  // The UTF-8 round trip leaves the name as it will be on disk.
  const last = Buffer.from(stored.split(/[/\\]/).pop()!)
    .toString()
    .replace(/\p{Cc}/gu, '')
    // Windows refuses these, and reads "record.md::$DATA" as record.md.
    .replace(/[<>:"|?*]/g, '_');
  // Checked after shortening, which can leave a different name behind.
  const name = trimEnding(shorten(trimEnding(last)));
  if (!name.trim() || DEVICE_NAME.test(name)) return fallback;
  if (RESERVED_WORKING_FILES.some((r) => foldName(r) === foldName(name))) return fallback;
  return name;
}

/** Windows drops trailing dots and spaces, so "a.txt." and "a.txt" are one file there. */
function trimEnding(name: string): string {
  return name.replace(/[. ]+$/, '');
}

function shorten(name: string): string {
  if (Buffer.byteLength(name) <= MAX_NAME_BYTES) return name;
  let ext = extname(name);
  // An "extension" that alone fills the limit isn't worth keeping.
  if (Buffer.byteLength(ext) >= MAX_NAME_BYTES) ext = '';
  let stem = '';
  let room = MAX_NAME_BYTES - Buffer.byteLength(ext);
  for (const char of name.slice(0, name.length - ext.length)) {
    room -= Buffer.byteLength(char);
    if (room < 0) break;
    stem += char;
  }
  return stem + ext;
}

/**
 * Filenames for every `kind: 'attachment'` association, for display only
 * (e.g. in `_readonly`) — so a fileId isn't the only way to tell
 * attachments apart. Resolves each one through its own
 * `attachmentRecordId` when the association has one (the specific upload
 * *this* reference came from), falling back the same way `filenameFor`
 * does. Best-effort — a lookup failure just omits that entry.
 */
export async function attachmentFilenames(
  stack: Stack,
  associations: Association[] | undefined,
): Promise<Map<Association, string>> {
  const attachments = (associations ?? []).filter(
    (a): a is Extract<Association, { kind: 'attachment' }> => a.kind === 'attachment',
  );
  const entries = await Promise.all(
    attachments.map(async (a): Promise<[Association, string] | undefined> => {
      try {
        const records = await stack.getAttachmentRecords(a.fileId);
        const resolved = resolveReferencedAttachment(records, {
          attachmentRecordId: a.attachmentRecordId,
        });
        const named = resolved?.content.filename;
        return typeof named === 'string' && named.trim() ? [a, named] : undefined;
      } catch {
        return undefined;
      }
    }),
  );
  return new Map(entries.filter((e): e is [Association, string] => e !== undefined));
}

function uniqueName(name: string, used: Set<string>): string {
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let candidate = name;
  for (let n = 2; used.has(foldName(candidate)); n++) {
    candidate = `${stem} (${n})${ext}`;
  }
  used.add(foldName(candidate));
  return candidate;
}
