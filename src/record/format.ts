/**
 * StackRecord -> the `record.md` text: YAML front matter for native and
 * scalar fields, the body below the divider. This renders an existing
 * record faithfully — it is the `hstack show` output and the starting
 * buffer for `hstack edit`. Scaffolding a *new* record from a schema, and
 * parsing the text back with validation, are Phase 3.
 * See docs/design.md § Schema-driven front matter.
 */

import type { Association, FieldDef, StackRecord, StackType, TypeSchema } from '@haverstack/core';
import { iso, oneLine } from '../util.js';
import { stringify } from 'yaml';

/**
 * Front-matter keys the CLI owns. A schema field with one of these names
 * cannot round-trip through the file (`tags` is the plausible one — it
 * maps to tag associations here); such a field is skipped, with a note.
 */
export const RESERVED_FRONT_MATTER_KEYS = ['id', 'type', 'parentId', 'tags', '_readonly'];

/**
 * The single field that renders as the body: the one `text` field, else a
 * `text` field literally named `body` or `text`, else none (front matter
 * only). Ambiguity is left for `hstack edit --body` to resolve.
 */
export function bodyFieldOf(type: StackType | null | undefined): string | null {
  if (!type) return null;
  const textFields = Object.entries(type.schema)
    .filter(([, def]) => def.kind === 'text')
    .map(([name]) => name);
  if (textFields.length === 1) return textFields[0];
  if (textFields.includes('body')) return 'body';
  if (textFields.includes('text')) return 'text';
  return null;
}

export type RenderOptions = {
  /** Also list optional fields the record does not set, commented out. */
  all?: boolean;
  /** Attachment association -> its resolved filename, for `_readonly`
   * display. See `attachmentFilenames()` in edit/attachments.ts. */
  attachmentFilenames?: Map<Association, string>;
};

export function renderRecord(
  record: StackRecord,
  type?: StackType | null,
  opts: RenderOptions = {},
): string {
  const body = bodyFieldOf(type);

  const front: Record<string, unknown> = { id: record.id, type: record.typeId };
  if (record.parentId) front.parentId = record.parentId;

  // Always present, even empty — parentId is movable and tags are always
  // settable, so both need to be visible to edit, not just to fill in.
  front.tags = (record.associations ?? []).filter((a) => a.kind === 'tag').map((a) => a.label);

  // Schema order when the type is known; declared fields first, then any
  // undeclared extras the record happens to carry.
  const order = type ? Object.keys(type.schema) : [];
  for (const key of Object.keys(record.content)) if (!order.includes(key)) order.push(key);
  for (const key of order) {
    if (key === body || RESERVED_FRONT_MATTER_KEYS.includes(key) || !(key in record.content))
      continue;
    front[key] = record.content[key];
  }

  front._readonly = readonlyBlock(record, opts.attachmentFilenames);

  let yaml = stringify(front, { lineWidth: 0 }).trimEnd();
  // A root record shows no live parentId to edit — splice a commented hint
  // in its place so moving the record is discoverable from `edit` alone.
  if (!record.parentId) {
    yaml = yaml.replace(
      `\ntype: ${record.typeId}`,
      `\ntype: ${record.typeId}\n# parentId:               # optional — id of a parent record`,
    );
  }
  if (opts.all && type) {
    const missing = unsetFieldLines(record, type, body);
    // A replacer function, because schema text such as an enum value `$$` is
    // a substitution pattern in a replacement string.
    if (missing.length > 0)
      yaml = yaml.replace('\n_readonly:', () => `\n${missing.join('\n')}\n_readonly:`);
  }

  const bodyValue = body ? record.content[body] : undefined;
  const bodyText = typeof bodyValue === 'string' ? bodyValue : '';
  return `---\n${yaml}\n---\n${bodyText ? `${bodyText}\n` : ''}`;
}

/**
 * Each schema field the record has no value for, laid out as the scaffold lays
 * it out but wholly commented out, so uncommenting sets it.
 */
function unsetFieldLines(record: StackRecord, type: StackType, body: string | null): string[] {
  const lines: string[] = [];
  for (const [name, def] of Object.entries(type.schema)) {
    if (name === body || name in record.content || RESERVED_FRONT_MATTER_KEYS.includes(name))
      continue;
    lines.push(...fieldLines(name, def).map(commentOut));
  }
  return lines;
}

/**
 * The `_readonly` mapping as `renderRecord` writes it. `hstack edit` keeps
 * this as the baseline the parse-time diff-guard compares against — pass
 * the exact same `attachmentFilenames` map to both call sites, or the
 * two renders won't match and every edit with an attachment will look
 * hand-tampered.
 */
export function readonlyBlock(
  record: StackRecord,
  attachmentFilenames?: Map<Association, string>,
): Record<string, unknown> {
  const ro: Record<string, unknown> = {
    version: record.version,
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
  };
  const { createdBy, updatedBy } = record;
  if (createdBy) ro.createdBy = createdBy;
  if (
    updatedBy &&
    (updatedBy.subjectId !== createdBy?.subjectId ||
      updatedBy.principalId !== createdBy?.principalId)
  ) {
    ro.updatedBy = updatedBy;
  }
  if (record.deletedAt) ro.deletedAt = iso(record.deletedAt);
  if (record.unlistedAt) ro.unlistedAt = iso(record.unlistedAt);

  const relatedAndFiles = (record.associations ?? [])
    .filter((a) => a.kind !== 'tag')
    .map((a) => {
      if (a.kind !== 'attachment') return a;
      const filename = attachmentFilenames?.get(a);
      return filename
        ? {
            kind: a.kind,
            label: a.label,
            filename,
            fileId: a.fileId,
            ...(a.attachmentRecordId && { attachmentRecordId: a.attachmentRecordId }),
          }
        : a;
    });
  if (relatedAndFiles.length > 0) ro.associations = relatedAndFiles;
  if (record.permissions && record.permissions.length > 0) ro.permissions = record.permissions;
  return ro;
}

/** A one-line human label for a record in a listing. */
export function summarize(record: StackRecord): string {
  for (const key of ['title', 'name', 'text', 'body', 'url', 'label']) {
    const value = record.content[key];
    if (typeof value === 'string' && value.trim().length > 0) return oneLine(value);
  }
  return '—';
}

/** `string`, `array<string>`, `enum<"a" | "b">`, `array<open>`, … for a schema field. */
export function fieldKindLabel(def: FieldDef): string {
  if (def.kind === 'array') return `array<${def.open ? 'open' : fieldKindLabel(def.items)}>`;
  if (def.kind === 'object' && def.open) return 'object<open>';
  // Quoted, so a value holding a space, `|` or newline stays one value on one line.
  if (def.kind === 'enum') return `enum<${def.values.map((v) => JSON.stringify(v)).join(' | ')}>`;
  return def.kind;
}

/** Lines for one schema field. Optional fields (and their subtrees) are commented out. */
export function fieldLines(
  name: string,
  def: TypeSchema[string],
  indent = 0,
  minimal = false,
): string[] {
  if (!def.required && minimal) return [];
  const pad = '  '.repeat(indent);
  const mark = def.required ? '' : '# ';
  const hint = [
    `${def.required ? 'required' : 'optional'} — ${fieldKindLabel(def)}`,
    ...itemEnumNotes(name, def),
  ].join('; ');

  // `open: true` declares no interior to scaffold — a single line stands
  // for the whole field, same as any other leaf.
  if (def.kind === 'object' && !def.open) {
    const nested = Object.entries(def.properties).flatMap(([k, d]) =>
      fieldLines(k, d, indent + 1, minimal),
    );
    // An optional object comments its whole subtree; a required one keeps
    // its required children live.
    const body = def.required ? nested : nested.map(commentOut);
    return [hinted(`${pad}${mark}${name}:`, hint), ...body];
  }

  const value =
    def.kind === 'array'
      ? ' []'
      : def.kind === 'object'
        ? ' {}'
        : def.kind === 'boolean'
          ? ' false'
          : '';
  return [hinted(`${pad}${mark}${name}:${value}`, hint)];
}

/** `<lhs>` padded to a column, then `  # <note>`. */
export function hinted(lhs: string, note: string): string {
  return `${lhs.padEnd(25)} # ${note}`;
}

function commentOut(line: string): string {
  const leading = line.match(/^\s*/)?.[0] ?? '';
  const rest = line.slice(leading.length);
  return rest.startsWith('# ') ? line : `${leading}# ${rest}`;
}

/**
 * A list of objects gets no line per item property, so the enums inside it
 * are named on the list's own line.
 */
function itemEnumNotes(name: string, def: FieldDef): string[] {
  let inner = def;
  while (inner.kind === 'array' && !inner.open) inner = inner.items;
  return def.kind === 'array' && inner.kind === 'object' ? enumNotes(name, def) : [];
}

function enumNotes(path: string, def: FieldDef): string[] {
  if (def.kind === 'enum') return [`${path}: ${fieldKindLabel(def)}`];
  if (def.kind === 'array' && !def.open) return enumNotes(`${path}[]`, def.items);
  if (def.kind === 'object' && !def.open) {
    return Object.entries(def.properties).flatMap(([k, d]) => enumNotes(`${path}.${k}`, d));
  }
  return [];
}

export function formatSchema(schema: TypeSchema, indent = 0): string {
  const pad = '  '.repeat(indent);
  const names = Object.keys(schema);
  if (names.length === 0) return `${pad}(no fields)`;
  const width = Math.max(...names.map((n) => n.length));

  const lines: string[] = [];
  for (const [name, def] of Object.entries(schema)) {
    const req = def.required ? '  required' : '';
    lines.push(`${pad}${name.padEnd(width)}  ${fieldKindLabel(def)}${req}`);
    // `open: true` leaves the interior undeclared — nothing to recurse into.
    let inner: FieldDef = def;
    while (inner.kind === 'array' && !inner.open) inner = inner.items;
    if (inner.kind === 'object' && !inner.open) {
      lines.push(formatSchema(inner.properties, indent + 1));
    }
  }
  return lines.join('\n');
}
