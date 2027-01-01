/**
 * The editing loop: `hstack new | edit | status | commit | discard`.
 *
 * `new`/`edit` materialise a working directory and return where it is —
 * launching the editor is the CLI layer's job (src/cli.ts), so this stays
 * testable without spawning a process. `commit` parses the file, writes what
 * changed back under `ifVersion`, and releases the lock.
 * See docs/design.md § The editing model.
 */

import type { AssociationEdit, Stack, StackRecord, StackType } from '@haverstack/core';
import { generateId } from '@haverstack/core';
import { loadConfig, type Config } from '../config.js';
import {
  bodyFieldOf,
  readonlyBlock,
  RESERVED_FRONT_MATTER_KEYS,
  renderRecord,
} from '../record/format.js';
import { scaffoldRecord } from '../record/scaffold.js';
import { parseRecord, RecordParseError } from '../record/parse.js';
import { attachmentFilenames, downloadEmbeds, reconcileAttachments } from '../edit/attachments.js';
import { deepEqual, iso } from '../util.js';
import { requireLiveRecord } from '../lookup.js';
import {
  acquireEdit,
  listEdits,
  readEditFile,
  releaseEdit,
  resolveEdit,
  writeEditFile,
  type LockData,
} from '../edit/lock.js';

// ---------------------------------------------------------------- new / edit

export type StartResult = { recordId: string; dir: string; file: string; warnings: string[] };

export type NewOptions = {
  id?: string;
  parent?: string;
  body?: string;
  minimal?: boolean;
};

export async function newRecord(
  stack: Stack,
  stackLabel: string,
  typeId: string,
  opts: NewOptions,
): Promise<StartResult> {
  const type = await stack.getType(typeId);
  if (!type) throw new Error(`No type "${typeId}". Register it with \`hstack types define\`.`);

  const bodyField = await resolveBodyField(type, opts.body, await loadConfig(), stackLabel);
  const recordId = opts.id ?? generateId();
  const text = scaffoldRecord(type, {
    id: recordId,
    parentId: opts.parent,
    bodyField,
    minimal: opts.minimal,
  });
  const dir = await acquireEdit(
    stackLabel,
    lock(recordId, typeId, 'new', bodyField, stackLabel),
    text,
  );
  return { recordId, dir, file: `${dir}/record.md`, warnings: [] };
}

export async function editRecord(
  stack: Stack,
  stackLabel: string,
  recordId: string,
): Promise<StartResult> {
  const record = await requireLiveRecord(stack, recordId);
  const type = await stack.getType(record.typeId);
  const bodyField = bodyFieldOf(type);
  const filenames = await attachmentFilenames(stack, record.associations);
  const text = renderRecord(record, type, { attachmentFilenames: filenames });
  const data = lock(recordId, record.typeId, 'edit', bodyField, stackLabel);
  data.baseVersion = record.version;
  data.readonly = readonlyBlock(record, filenames);

  const dir = await acquireEdit(stackLabel, data, text);
  const warnings = await downloadEmbeds(stack, recordId, dir);
  return { recordId, dir, file: `${dir}/record.md`, warnings };
}

// ---------------------------------------------------------------- status

export async function editStatus(stackLabel: string): Promise<string> {
  const edits = await listEdits(stackLabel);
  if (edits.length === 0) return 'No edits in progress.';

  const idW = Math.max(6, ...edits.map((e) => e.recordId.length));
  const typeW = Math.max(4, ...edits.map((e) => e.data.typeId.length));
  const rows = edits.map((e) => {
    const state = e.stale ? `stale — ${e.staleReason}` : 'open';
    return `${e.recordId.padEnd(idW)}  ${e.data.typeId.padEnd(typeW)}  ${e.data.mode.padEnd(4)}  ${age(e.data.startedAt)}  ${state}`;
  });
  return [`${'RECORD'.padEnd(idW)}  ${'TYPE'.padEnd(typeW)}  MODE  AGE   STATE`, ...rows].join(
    '\n',
  );
}

// ---------------------------------------------------------------- commit

export type CommitOptions = { force?: boolean };
export type CommitOutcome = {
  ok: boolean;
  message: string;
  /** Set when the file was rejected and rewritten with notes — reopen the editor here. */
  reopen?: string;
};

export async function commitEdit(
  stack: Stack,
  stackLabel: string,
  recordId: string | undefined,
  opts: CommitOptions,
): Promise<CommitOutcome> {
  const edit = await resolveEdit(stackLabel, recordId);
  const { data, dir } = edit;
  const type = await stack.getType(data.typeId);
  const raw = await readEditFile(dir);
  const text = stripNotes(raw);

  let parsed;
  try {
    parsed = parseRecord(text, type, {
      bodyField: data.bodyField ?? undefined,
      expectId: data.mode === 'edit' ? data.recordId : undefined,
      expectType: data.typeId,
      readonlyBaseline: data.mode === 'edit' ? data.readonly : undefined,
    });
  } catch (err) {
    if (!(err instanceof RecordParseError)) throw err;
    await writeEditFile(dir, notesBanner(err) + text);
    return {
      ok: false,
      reopen: dir,
      message: `${err.message}\n\nFix ${dir}/record.md and run \`hstack commit\` again.`,
    };
  }

  try {
    if (data.mode === 'new') {
      const record = await stack.create(data.typeId, parsed.content, {
        id: parsed.id ?? data.recordId,
        parentId: parsed.parentId ?? undefined,
        associations: [...new Set(parsed.tags)].map((label) => ({ kind: 'tag', label })),
      });
      // Attaching is a no-bump write, so create()'s version is the one the
      // record ends on.
      const warnings = await reconcileAttachments(stack, record.id, dir);
      await releaseEdit(dir);
      return {
        ok: true,
        message: withWarnings(
          `Created ${record.id} (${data.typeId}), v${record.version}.`,
          warnings,
        ),
      };
    }

    const record = await requireLiveRecord(stack, data.recordId);
    const patch = buildPatch(record.content, parsed.content, data.bodyField);
    const tagEdits = diffTags(record, parsed.tags);
    const fence = { ifVersion: opts.force ? undefined : data.baseVersion };

    // The writes that leave the version alone go first: a failure part-way
    // leaves `baseVersion` current, so running `commit` again is safe.
    if (parsed.parentId !== (record.parentId ?? null)) {
      await stack.setParent(record.id, parsed.parentId, fence);
    }
    if (tagEdits.length > 0) await stack.editAssociations(record.id, tagEdits, fence);
    const written =
      Object.keys(patch).length > 0 ? await stack.patchContent(record.id, patch, fence) : record;

    const warnings = await reconcileAttachments(stack, record.id, dir);
    await releaseEdit(dir);
    return {
      ok: true,
      message: withWarnings(`Committed ${record.id}, v${written.version}.`, warnings),
    };
  } catch (err) {
    // Match on the stable `code` rather than `instanceof`: a linked dev
    // setup can load two copies of @haverstack/core, and the stack's errors
    // then fail an identity check against this package's classes.
    const code = stackErrorCode(err);
    if (code === 'version_conflict') {
      const v = err as { actualVersion?: number };
      return {
        ok: false,
        message:
          `Conflict: "${data.recordId}" moved to v${v.actualVersion} while you were editing ` +
          `(you started from v${data.baseVersion}).\nReview with \`hstack show ${data.recordId} --history\`, ` +
          `then re-\`hstack edit\` or \`hstack commit --force\`. Your working copy is kept.`,
      };
    }
    // Any other recognized Stack error (bad/missing parentId, an
    // undeclared or malformed content field, …) — the message already
    // names what's wrong; the working copy survives so the fix costs
    // nothing.
    if (code) {
      return {
        ok: false,
        message: `${(err as Error).message}\nYour working copy is kept at ${dir}.`,
      };
    }
    throw err;
  }
}

function stackErrorCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

function withWarnings(base: string, warnings: string[]): string {
  return warnings.length > 0 ? [base, ...warnings.map((w) => `  ! ${w}`)].join('\n') : base;
}

// ---------------------------------------------------------------- discard

export async function discardEdit(
  stackLabel: string,
  recordId: string | undefined,
  opts: { stale?: boolean },
): Promise<string> {
  if (opts.stale) {
    const stale = (await listEdits(stackLabel)).filter((e) => e.stale);
    for (const e of stale) await releaseEdit(e.dir);
    return stale.length ? `Discarded ${stale.length} stale edit(s).` : 'No stale edits.';
  }
  const edit = await resolveEdit(stackLabel, recordId);
  await releaseEdit(edit.dir);
  return `Discarded the edit for ${edit.recordId}.`;
}

// ---------------------------------------------------------------- helpers

function lock(
  recordId: string,
  typeId: string,
  mode: LockData['mode'],
  bodyField: string | null,
  stackLabel: string,
): LockData {
  return { recordId, typeId, mode, bodyField, startedAt: iso(new Date()), stack: stackLabel };
}

async function resolveBodyField(
  type: StackType,
  flag: string | undefined,
  config: Config,
  stackLabel: string,
): Promise<string | null> {
  if (flag) return flag;
  const perType =
    config.profiles[stackLabel]?.body?.[type.id] ??
    config.profiles[stackLabel]?.body?.[type.baseId];
  if (perType) return perType;

  const textFields = Object.entries(type.schema).filter(([, d]) => d.kind === 'text');
  if (textFields.length > 1 && !bodyFieldOf(type)) {
    throw new Error(
      `Type ${type.id} has ${textFields.length} text fields — pass --body <field> ` +
        `(or set one under [profiles.<name>.body] in config.toml).`,
    );
  }
  return bodyFieldOf(type);
}

/** The fields the file changes, as a merge patch: a removed field is `null`. */
function buildPatch(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  bodyField: string | null,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(after)) {
    if (value === null && !(key in before)) continue;
    if (!deepEqual(before[key], value)) patch[key] = value;
  }
  for (const key of Object.keys(before)) {
    if (RESERVED_FRONT_MATTER_KEYS.includes(key) || key in after) continue;
    // A blank body parses as no field at all, which is no change to a blank one.
    if (key === bodyField && String(before[key]).trim() === '') continue;
    patch[key] = null;
  }
  return patch;
}

function diffTags(record: StackRecord, desired: string[]): AssociationEdit[] {
  const current = new Set(
    (record.associations ?? []).filter((a) => a.kind === 'tag').map((a) => a.label),
  );
  const want = new Set(desired);
  const edit = (op: AssociationEdit['op'], label: string): AssociationEdit => ({
    op,
    association: { kind: 'tag', label },
  });
  return [
    ...[...want].filter((l) => !current.has(l)).map((l) => edit('add', l)),
    ...[...current].filter((l) => !want.has(l)).map((l) => edit('remove', l)),
  ];
}

const NOTES_RE = /^(?:[ \t]*(?:#[^\n]*)?\n)*(?=---\n)/;

function stripNotes(text: string): string {
  return text.replace(NOTES_RE, '');
}

function notesBanner(err: RecordParseError): string {
  return [
    '# ✗ commit rejected — fix these, then run `hstack commit` again:',
    ...err.issues.map((i) => `#   ${i.path ? `${i.path}: ` : ''}${i.message}`),
    '',
    '',
  ].join('\n');
}

function age(startedAt: string): string {
  const ms = Date.now() - new Date(startedAt).getTime();
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  return hr < 24 ? `${hr}h` : `${Math.floor(hr / 24)}d`;
}
