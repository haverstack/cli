/**
 * `hstack tag | link` — add and remove associations directly, outside an
 * edit session. Typing a Crockford-32 record id, a DID, or a relationship
 * target union into a text file is exactly what a text editor is bad at;
 * this is the porcelain half of docs/design.md § Associations — a hybrid
 * split (`tags:` in front matter covers the common case day to day).
 * `link` names its target with `--to` (src/target.ts).
 *
 * These are **no-bump** writes: they leave `version` and
 * `updatedAt` where they stand, so there is no version to report back and
 * a repeat is a silent no-op — hence the before/after comparison that
 * distinguishes "done" from "already so".
 */

import type { Association, Stack, StackRecord } from '@haverstack/core';
import { requireLiveRecord } from '../lookup.js';
import { parseLinkTarget, showLinkTarget } from '../target.js';
import type { CommandResult } from '../util.js';

/** How many associations the record carries — enough to tell a no-op apart. */
function count(record: StackRecord): number {
  return (record.associations ?? []).length;
}

function has(associations: Association[] | undefined, label: string): boolean {
  return (associations ?? []).some((a) => a.kind === 'tag' && a.label === label);
}

export type TagChange = { recordId: string; label: string; changed: boolean };

export async function tagAdd(
  stack: Stack,
  id: string,
  label: string,
): Promise<CommandResult<TagChange>> {
  const before = await requireLiveRecord(stack, id);
  const result = (changed: boolean, text: string) => ({
    data: { recordId: id, label, changed },
    text,
  });
  if (has(before.associations, label)) return result(false, `${id} is already tagged "${label}".`);
  await stack.editAssociations(id, [{ op: 'add', association: { kind: 'tag', label } }]);
  return result(true, `${id} is tagged "${label}".`);
}

export async function tagRemove(
  stack: Stack,
  id: string,
  label: string,
): Promise<CommandResult<TagChange>> {
  const before = await requireLiveRecord(stack, id);
  const result = (changed: boolean, text: string) => ({
    data: { recordId: id, label, changed },
    text,
  });
  if (!has(before.associations, label)) {
    return result(false, `${id} is not tagged "${label}" — nothing to remove.`);
  }
  await stack.editAssociations(id, [{ op: 'remove', association: { kind: 'tag', label } }]);
  return result(true, `${id} is no longer tagged "${label}".`);
}

export type LinkChange = {
  recordId: string;
  label: string;
  target: ReturnType<typeof parseLinkTarget>;
  changed: boolean;
};

export async function linkAdd(
  stack: Stack,
  id: string,
  label: string,
  to: string,
): Promise<CommandResult<LinkChange>> {
  const target = parseLinkTarget(to);
  const before = await requireLiveRecord(stack, id);
  const after = await stack.editAssociations(id, [
    { op: 'add', association: { kind: 'relationship', label, target } },
  ]);
  const arrow = `${id} --${label}--> ${showLinkTarget(target)}`;
  const changed = count(after) !== count(before);
  return {
    data: { recordId: id, label, target, changed },
    text: changed ? `${arrow}.` : `${arrow} — already linked.`,
  };
}

export async function linkRemove(
  stack: Stack,
  id: string,
  label: string,
  to: string,
): Promise<CommandResult<LinkChange>> {
  const target = parseLinkTarget(to);
  const before = await requireLiveRecord(stack, id);
  const after = await stack.editAssociations(id, [
    { op: 'remove', association: { kind: 'relationship', label, target } },
  ]);
  const arrow = `${id} --${label}--> ${showLinkTarget(target)}`;
  const changed = count(after) !== count(before);
  return {
    data: { recordId: id, label, target, changed },
    text: changed ? `Removed ${arrow}.` : `No such link: ${arrow} — nothing to remove.`,
  };
}
