/**
 * scaffoldRecord — a fresh `record.md` for `hstack new`, derived from a
 * type's schema: required fields present, optional fields commented out,
 * each line labelled with its kind. The body section exists only if the
 * type has a body field. See docs/design.md § Schema-driven front matter.
 */

import type { StackType } from '@haverstack/core';
import { bodyFieldOf, fieldLines, hinted, RESERVED_FRONT_MATTER_KEYS } from './format.js';

export type ScaffoldOptions = {
  /** Client-minted id to pin, from `--id`. */
  id?: string;
  /** Parent record id, from `--parent`. */
  parentId?: string;
  /** Override which text field is the body (from `--body` / config). */
  bodyField?: string | null;
  /** Only required fields — skip the commented-out optionals. */
  minimal?: boolean;
};

export function scaffoldRecord(type: StackType, opts: ScaffoldOptions = {}): string {
  const body = opts.bodyField !== undefined ? opts.bodyField : bodyFieldOf(type);

  const lines = ['---'];
  lines.push(
    opts.id ? `id: ${opts.id}` : hinted('# id:', 'optional — supply to pin the record id'),
  );
  lines.push(`type: ${type.id}`);
  lines.push(
    opts.parentId
      ? `parentId: ${opts.parentId}`
      : hinted('# parentId:', 'optional — id of a parent record'),
  );
  lines.push('tags: []');

  for (const [name, entry] of Object.entries(type.schema)) {
    if (name === body) continue;
    if (RESERVED_FRONT_MATTER_KEYS.includes(name)) {
      lines.push(
        `# note: content field "${name}" collides with a reserved key — not editable here`,
      );
      continue;
    }
    lines.push(...fieldLines(name, entry, 0, Boolean(opts.minimal)));
  }

  lines.push('---');
  return `${lines.join('\n')}\n${body ? '\n' : ''}`;
}
