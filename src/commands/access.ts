/**
 * `hstack perm | grant` — who may read or write one record, and who may
 * create/read/update/delete a whole type family.
 *
 * Record permissions are one element per bit per grantee. Each command makes
 * one `editAccess()` call naming only the elements it changes, so read and
 * write move together and nothing restates the rest of the ACL over someone
 * else's change. Both commands name their target with `--to` (src/target.ts).
 * See docs/design.md § Associations.
 */

import type {
  AssociationEdit,
  AuthorityAssociation,
  GrantAction,
  GrantQuery,
  Stack,
} from '@haverstack/core';
import { requireLiveRecord } from '../lookup.js';
import {
  parseGrantQuery,
  parseGrantTarget,
  parsePermissionTarget,
  showGrantTarget,
  showPermissionTarget,
  type PermissionTarget,
} from '../target.js';
import type { CommandResult } from '../util.js';

// ---------------------------------------------------------------- perm

type Bits = { read: boolean; write: boolean };

/** The element a target + bit names, or null where the pair names none. */
function elementFor(
  target: PermissionTarget,
  label: 'read' | 'write',
): AuthorityAssociation | null {
  if (target.kind === 'anyone') return label === 'read' ? { kind: 'anyone', label: 'read' } : null;
  return { kind: 'permission', label, grantee: target };
}

function sameGrantee(a: PermissionTarget, b: PermissionTarget): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'entity' && b.kind === 'entity') return a.entityId === b.entityId;
  if (a.kind === 'group' && b.kind === 'group') {
    return a.groupId === b.groupId && a.role === b.role;
  }
  return a.kind === 'anyone';
}

/** An ACL element as the target it names, so both halves compare as one. */
function granteeOf(p: AuthorityAssociation): PermissionTarget {
  return p.kind === 'anyone' ? { kind: 'anyone' } : p.grantee;
}

function bitsOf(permissions: AuthorityAssociation[] | undefined, target: PermissionTarget): Bits {
  const held = (label: 'read' | 'write') =>
    (permissions ?? []).some((p) => p.label === label && sameGrantee(granteeOf(p), target));
  return { read: held('read'), write: held('write') };
}

function describeBits(bits: Bits): string {
  const named = [bits.read && 'read', bits.write && 'write'].filter(Boolean);
  return named.length > 0 ? named.join('+') : 'nothing';
}

/** One edit per named bit that the target can carry. */
function editsFor(
  op: AssociationEdit['op'],
  target: PermissionTarget,
  { read, write }: Bits,
): AssociationEdit[] {
  const labels = [...(read ? ['read' as const] : []), ...(write ? ['write' as const] : [])];
  return labels.map((label) => ({ op, association: elementFor(target, label)! }));
}

export type PermissionChange = {
  recordId: string;
  target: PermissionTarget;
  before: Bits;
  after: Bits;
  changed: boolean;
};

function permissionResult(
  recordId: string,
  target: PermissionTarget,
  before: Bits,
  after: Bits,
  text: string,
): CommandResult<PermissionChange> {
  const changed = before.read !== after.read || before.write !== after.write;
  return { data: { recordId, target, before, after, changed }, text };
}

export async function permAdd(
  stack: Stack,
  id: string,
  to: string,
  read: boolean,
  write: boolean,
): Promise<CommandResult<PermissionChange>> {
  const target = parsePermissionTarget(to);
  if (target.kind === 'anyone' && write) {
    throw new Error('`anyone` carries read only. Name a DID or a group to grant write.');
  }
  // `anyone` has exactly one bit, so naming it is naming the whole element.
  if (target.kind === 'anyone') read = true;
  if (!read && !write) throw new Error('Nothing to grant — pass --read and/or --write.');

  const before = bitsOf((await requireLiveRecord(stack, id)).permissions, target);

  const record = await stack.editAccess(id, editsFor('add', target, { read, write }));

  const after = bitsOf(record.permissions, target);
  const who = showPermissionTarget(target);
  const text =
    before.read === after.read && before.write === after.write
      ? `${id}: ${who} could already ${describeBits(after)} — nothing to do.`
      : `${id}: ${who} can now ${describeBits(after)}.`;
  return permissionResult(id, target, before, after, text);
}

export async function permRemove(
  stack: Stack,
  id: string,
  to: string,
  read: boolean,
  write: boolean,
): Promise<CommandResult<PermissionChange>> {
  const target = parsePermissionTarget(to);
  // Naming no bit withdraws the target's access entirely.
  if (!read && !write) {
    read = true;
    write = target.kind !== 'anyone';
  }
  if (target.kind === 'anyone' && write) {
    throw new Error('`anyone` carries read only — there is no write bit to remove.');
  }

  const before = bitsOf((await requireLiveRecord(stack, id)).permissions, target);

  const record = await stack.editAccess(id, editsFor('remove', target, { read, write }));

  const after = bitsOf(record.permissions, target);
  const who = showPermissionTarget(target);
  let text: string;
  if (before.read === after.read && before.write === after.write) {
    text = `${id}: ${who} had no ${describeBits({ read, write })} to remove — nothing to do.`;
  } else if (after.read || after.write) {
    text = `${id}: ${who} can now only ${describeBits(after)}.`;
  } else {
    text = `${id}: ${who} no longer reaches it.`;
  }
  return permissionResult(id, target, before, after, text);
}

/**
 * Who reaches a record. The stored form is one element per bit, which is
 * what `--json` and `_readonly` show; this collapses the two bits a
 * grantee may hold onto one line. Targets print in `--to`'s own grammar,
 * unelided, so a row can be pasted straight back into a command.
 */
export async function permList(
  stack: Stack,
  id: string,
): Promise<CommandResult<AuthorityAssociation[]>> {
  const record = await requireLiveRecord(stack, id);
  const permissions = record.permissions ?? [];
  if (permissions.length === 0) {
    return { data: permissions, text: `${id} is private — only the stack owner reaches it.` };
  }

  const byTarget = new Map<string, Bits>();
  for (const p of permissions) {
    const who = showPermissionTarget(granteeOf(p));
    const bits = byTarget.get(who) ?? { read: false, write: false };
    bits[p.label] = true;
    byTarget.set(who, bits);
  }

  const whoW = Math.max('TARGET'.length, ...[...byTarget.keys()].map((w) => w.length));
  const text = [
    `${'TARGET'.padEnd(whoW)}  ACCESS`,
    ...[...byTarget].map(([who, bits]) => `${who.padEnd(whoW)}  ${describeBits(bits)}`),
  ].join('\n');
  return { data: permissions, text };
}

// ---------------------------------------------------------------- grant

/** A stored grant's grantee as a `--to` string, for a listing's output. */
const describeGrantee = (grantee: GrantQuery | undefined): string =>
  grantee ? showGrantTarget(grantee) : '—';

export type GrantChange = {
  baseId: string;
  grantee: ReturnType<typeof parseGrantTarget>;
  actions: GrantAction[];
};

export async function grantAdd(
  stack: Stack,
  baseId: string,
  to: string,
  actions: GrantAction[],
): Promise<CommandResult<GrantChange>> {
  const grantee = parseGrantTarget(to);
  await stack.grantType(baseId, { grantee, actions });
  return {
    data: { baseId, grantee, actions },
    text: `Granted ${describeGrantee(grantee)} [${actions.join(', ')}] on ${baseId}.`,
  };
}

export async function grantRemove(
  stack: Stack,
  baseId: string,
  to: string,
  actions: GrantAction[],
): Promise<CommandResult<GrantChange & { revoked: number }>> {
  const grantee = parseGrantTarget(to);
  const withdrawn = await stack.revokeType(baseId, { grantee, actions });
  const what = `${describeGrantee(grantee)} [${actions.join(', ')}] on ${baseId}`;
  return {
    data: { baseId, grantee, actions, revoked: withdrawn.length },
    text:
      withdrawn.length === 0
        ? `No grant matched ${what} — nothing to revoke.`
        : `Revoked ${withdrawn.length} grant(s): ${what}.`,
  };
}

export type ListedGrant = { baseId: string; grantee?: GrantQuery; actions: GrantAction[] };

export async function grantList(
  stack: Stack,
  baseId?: string,
  to?: string,
): Promise<CommandResult<ListedGrant[]>> {
  // This filter is the CLI's own, and a versioned id would match nothing without saying why.
  if (baseId?.includes('@')) {
    throw new Error(`--type takes a base id (no @version), not "${baseId}".`);
  }
  const query = to === undefined ? undefined : parseGrantQuery(to);
  const all = await stack.listTypeGrants(query);
  const rows = all.map((r) => r.content).filter((g) => !baseId || g.baseId === baseId);

  if (rows.length === 0) return { data: rows, text: 'No grants.' };

  const typeW = Math.max(4, ...rows.map((g) => g.baseId.length));
  const targetW = Math.max('TARGET'.length, ...rows.map((g) => describeGrantee(g.grantee).length));
  const lines = rows.map(
    (g) =>
      `${g.baseId.padEnd(typeW)}  ${describeGrantee(g.grantee).padEnd(targetW)}  ${g.actions.join(', ')}`,
  );
  const header = `${'TYPE'.padEnd(typeW)}  ${'TARGET'.padEnd(targetW)}  ACTIONS`;
  return { data: rows, text: [header, ...lines].join('\n') };
}
