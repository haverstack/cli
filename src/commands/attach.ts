/**
 * `hstack attach` — attach a file outside an edit session, or under a
 * label other than `embed`. The common case (files dropped in the working
 * directory during `hstack edit`) is handled by commit's own reconcile;
 * see src/edit/attachments.ts and docs/design.md § Attachments — both ways.
 * Associating is a no-bump write, so neither verb reports a version.
 */

import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Stack } from '@haverstack/core';
import { inferContentTypeFromFilename } from '@haverstack/core/wire';
import { requireLiveRecord } from '../lookup.js';
import { fromCwd } from '../environment.js';
import type { CommandResult } from '../util.js';

export type Attached = {
  recordId: string;
  label: string;
  filename: string;
  fileId: string;
  attachmentRecordId: string;
};

export async function attachAdd(
  stack: Stack,
  id: string,
  label: string,
  filePath: string,
): Promise<CommandResult<Attached>> {
  await requireLiveRecord(stack, id);

  let bytes: Uint8Array;
  try {
    bytes = await readFile(fromCwd(filePath));
  } catch (err) {
    throw new Error(`Could not read "${filePath}": ${(err as Error).message}`, { cause: err });
  }

  const name = basename(filePath);
  const mimeType = inferContentTypeFromFilename(name) ?? 'application/octet-stream';
  const attachment = await stack.putAttachment(bytes, { mimeType, filename: name });
  // `attachmentRecordId` names the upload this particular reference came
  // from, so a filename lookup resolves to it rather than to whichever
  // other record happened to upload the same bytes.
  await stack.editAssociations(id, [
    {
      op: 'add',
      association: {
        kind: 'attachment',
        label,
        fileId: attachment.content.fileId,
        attachmentRecordId: attachment.id,
      },
    },
  ]);
  const { fileId } = attachment.content;
  return {
    data: { recordId: id, label, filename: name, fileId, attachmentRecordId: attachment.id },
    text: `${id}: attached "${name}" (${fileId.slice(0, 12)}…) as "${label}".`,
  };
}

export type Detached = { recordId: string; label: string; fileId: string; changed: boolean };

export async function attachRemove(
  stack: Stack,
  id: string,
  label: string,
  fileId: string,
): Promise<CommandResult<Detached>> {
  const before = await requireLiveRecord(stack, id);
  const after = await stack.editAssociations(id, [
    { op: 'remove', association: { kind: 'attachment', label, fileId } },
  ]);
  const changed = (after.associations ?? []).length !== (before.associations ?? []).length;
  return {
    data: { recordId: id, label, fileId, changed },
    text: changed
      ? `${id}: detached "${label}" (${fileId.slice(0, 12)}…).`
      : `${id}: no "${label}" attachment for ${fileId.slice(0, 12)}… — nothing to detach.`,
  };
}
