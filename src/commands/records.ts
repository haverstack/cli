/**
 * `hstack ls | show | versions | rm | restore` — read records, and the two
 * lifecycle verbs that don't need an editor.
 *
 * Every listing loops the cursor to exhaustion (see paginate.ts); `data` is
 * the raw records, for `--json` piping. `show` renders the `record.md` view
 * (record/format.ts). See docs/design.md § Command surface.
 */

import type { RecordFilter, Stack, StackRecord, RecordVersion } from '@haverstack/core';
import { queryAll } from '../paginate.js';
import { renderRecord, summarize } from '../record/format.js';
import { attachmentFilenames } from '../edit/attachments.js';
import { shortDid } from '../config.js';
import { findRecord } from '../lookup.js';
import { iso, type CommandResult } from '../util.js';

export type ListOptions = {
  typeId?: string;
  base?: string;
  parent?: string;
  root?: boolean;
  tags?: string[];
  limit?: number;
};

export async function listRecords(
  stack: Stack,
  opts: ListOptions,
): Promise<CommandResult<StackRecord[]>> {
  if (opts.root && opts.parent) {
    throw new Error('Pass either --root or --parent <id>, not both.');
  }

  const filter: RecordFilter = {};
  if (opts.typeId) filter.typeId = opts.typeId;
  if (opts.base) filter.baseId = opts.base;
  if (opts.root) filter.parentId = null;
  else if (opts.parent) filter.parentId = opts.parent;
  if (opts.tags && opts.tags.length > 0) filter.tags = opts.tags;

  const records = await queryAll(stack, { filter }, opts.limit);
  if (records.length === 0) return { data: records, text: 'No matching records.' };

  // The type column is redundant when the query already pins one exact type.
  const showType = !(opts.typeId && !opts.base);
  const idWidth = Math.max(2, ...records.map((r) => r.id.length));
  const typeWidth = showType ? Math.max(4, ...records.map((r) => r.typeId.length)) : 0;

  const row = (id: string, type: string, summary: string) =>
    (showType
      ? `${id.padEnd(idWidth)}  ${type.padEnd(typeWidth)}  ${summary}`
      : `${id.padEnd(idWidth)}  ${summary}`
    ).trimEnd();

  const text = [
    row('ID', 'TYPE', 'SUMMARY'),
    ...records.map((r) => row(r.id, r.typeId, r.deletedAt ? '(deleted)' : summarize(r))),
  ].join('\n');
  return { data: records, text };
}

export type ShowOptions = {
  history?: boolean;
  /** The caller wants `data` alone: skip rendering, and the lookups it needs. */
  dataOnly?: boolean;
};

export type ShowData = StackRecord | { record: StackRecord; versions: RecordVersion[] };

export async function showRecord(
  stack: Stack,
  id: string,
  opts: ShowOptions,
): Promise<CommandResult<ShowData>> {
  const record = await findRecord(stack, id);
  const type = await stack.getType(record.typeId);
  const versions = opts.history ? await stack.getVersions(id) : undefined;
  const data = versions ? { record, versions } : record;
  if (opts.dataOnly) return { data, text: '' };

  const filenames = await attachmentFilenames(stack, record.associations);
  let text = renderRecord(record, type, { attachmentFilenames: filenames });
  if (versions) {
    text += `\nVersions\n${formatVersions(record, versions)}`;
  }
  return { data, text };
}

export async function recordVersions(
  stack: Stack,
  id: string,
): Promise<CommandResult<RecordVersion[]>> {
  const record = await findRecord(stack, id);
  const versions = await stack.getVersions(id);
  return { data: versions, text: formatVersions(record, versions) };
}

export type Removal = {
  recordId: string;
  /** `none` when a soft delete found the record already deleted. */
  action: 'deleted' | 'purged' | 'none';
  /** Files a purged record referenced, whose bytes are still stored. */
  referencedFileIds: string[];
};

export async function removeRecord(
  stack: Stack,
  id: string,
  hard: boolean,
): Promise<CommandResult<Removal>> {
  const record = await findRecord(stack, id);
  const result = (action: Removal['action'], text: string, referencedFileIds: string[] = []) => ({
    data: { recordId: id, action, referencedFileIds },
    text,
  });
  if (hard) {
    // A purge destroys the only rows naming the files the record
    // referenced, so core reports them rather than deleting bytes on its
    // own — GC can no longer see they were ever referenced.
    const { referencedFileIds } = await stack.delete(id, { purge: true });
    const purged = `Purged ${id}. This cannot be undone.`;
    const text =
      referencedFileIds.length === 0
        ? purged
        : [
            purged,
            `It referenced ${referencedFileIds.length} file(s); their bytes are still stored:`,
            ...referencedFileIds.map((f) => `  ${f}`),
          ].join('\n');
    return result('purged', text, referencedFileIds);
  }
  if (record.deletedAt) {
    return result('none', `${id} is already deleted. \`hstack restore ${id}\` to bring it back.`);
  }
  await stack.delete(id);
  return result('deleted', `Deleted ${id} (soft). \`hstack restore ${id}\` to undo.`);
}

export type Restoration = { recordId: string; changed: boolean; version: number };

export async function restoreRecord(stack: Stack, id: string): Promise<CommandResult<Restoration>> {
  const record = await findRecord(stack, id);
  if (!record.deletedAt) {
    return {
      data: { recordId: id, changed: false, version: record.version },
      text: `${id} is not deleted.`,
    };
  }
  const restored = await stack.undelete(id);
  return {
    data: { recordId: id, changed: true, version: restored.version },
    text: `Restored ${id}, v${restored.version}.`,
  };
}

function formatVersions(record: StackRecord, versions: RecordVersion[]): string {
  if (versions.length === 0) return `Record is at v${record.version} with no prior versions.`;

  const actor = (v: RecordVersion) => {
    const who = v.updatedBy ?? v.createdBy;
    if (!who) return '—';
    const subject = shortDid(who.subjectId);
    return who.principalId ? `${subject} via ${shortDid(who.principalId)}` : subject;
  };
  const actorWidth = Math.max(2, ...versions.map((v) => actor(v).length));

  const lines = [
    `VER  UPDATED                   ${'BY'.padEnd(actorWidth)}  TYPE`,
    ...versions.map(
      (v) =>
        `${String(v.version).padEnd(3)}  ${iso(v.updatedAt).padEnd(24)}  ` +
        `${actor(v).padEnd(actorWidth)}  ${v.typeId}`,
    ),
  ];
  lines.push(`current: v${record.version}`);
  return lines.join('\n');
}
