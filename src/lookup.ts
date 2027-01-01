/**
 * Finding the record a command was given. Core's `get()` answers `null` for a
 * soft-deleted record, which would read as "no such record"; every command
 * looks through here so a deleted one is named as such.
 * See docs/design.md § Soft-deleted records.
 */

import type { RecordId, Stack, StackRecord } from '@haverstack/core';

/** A record, soft-deleted ones included. */
export async function findRecord(stack: Stack, id: RecordId): Promise<StackRecord> {
  const record = await stack.get(id, { includeDeleted: true });
  if (!record) throw new Error(`No record "${id}".`);
  return record;
}

/** A record a command may act on: a soft-deleted one is refused with the way back. */
export async function requireLiveRecord(stack: Stack, id: RecordId): Promise<StackRecord> {
  const record = await findRecord(stack, id);
  if (record.deletedAt) {
    throw new Error(`Record "${id}" is deleted. Run \`hstack restore ${id}\` first.`);
  }
  return record;
}
